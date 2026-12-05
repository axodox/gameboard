using System.Text;
using Gameboard.Server.Storage;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Storage;

public sealed class SafeFileTests : IDisposable
{
    private readonly TempFolder temp = new();
    private readonly FakeTimeProvider time = new();
    private readonly TestLogger logger = new();
    private readonly SafeFile files;

    public SafeFileTests() => files = new SafeFile(time, logger);

    public void Dispose() => temp.Dispose();

    private string Main => temp.PathOf("data/games/x.json");

    private static byte[] Bytes(string text) => Encoding.UTF8.GetBytes(text);

    private async Task<string?> ReadText(string path) =>
        await files.ReadAsync(path) is { } content ? Encoding.UTF8.GetString(content) : null;

    /// <summary>Puts the files an interrupted write leaves behind in place (null: no such file).</summary>
    private void Leave(string? main, string? old, string? @new)
    {
        if (main is not null) temp.Write("data/games/x.json", main);
        if (old is not null) temp.Write("data/games/x.old.json", old);
        if (@new is not null) temp.Write("data/games/x.new.json", @new);
    }

    /// <summary>Safe files whose moves or deletes fail (as if another process held the file for too long) where asked.</summary>
    private SafeFile Failing(Func<string, string, bool>? move = null, Func<string, bool>? delete = null)
    {
        var real = SafeFile.FileEntries;
        return new SafeFile(time, logger, real with
        {
            Move = (from, to) =>
            {
                if (move?.Invoke(Path.GetFileName(from), Path.GetFileName(to)) == true) throw new IOException($"{from} is locked.");
                real.Move(from, to);
            },
            Delete = path =>
            {
                if (delete?.Invoke(Path.GetFileName(path)) == true) throw new IOException($"{path} is locked.");
                real.Delete(path);
            }
        });
    }

    [Fact]
    public void Temporary_files_sit_next_to_the_main_one()
    {
        Assert.Equal(temp.PathOf("data/games/x.new.json"), SafeFile.NewPath(Main));
        Assert.Equal(temp.PathOf("data/games/x.old.json"), SafeFile.OldPath(Main));
        Assert.Equal(temp.PathOf("data.import-new"), SafeFile.NewFolderPath(temp.Data));

        Assert.Equal(Main, SafeFile.MainPath(SafeFile.NewPath(Main)));
        Assert.Equal(Main, SafeFile.MainPath(temp.PathOf("data/games/x.OLD.json")));
        Assert.Equal(Main, SafeFile.MainPath(Main));
        Assert.Equal(temp.PathOf("data/games/x.newer.json"), SafeFile.MainPath(temp.PathOf("data/games/x.newer.json")));
    }

    [Fact]
    public async Task A_write_replaces_the_file_and_leaves_nothing_behind()
    {
        Assert.Null(await ReadText(Main));

        await files.WriteAsync(Main, Bytes("v1"));
        Assert.Equal("v1", await ReadText(Main));

        var committed = false;
        await files.WriteAsync(Main, Bytes("v2"), () => committed = true);
        Assert.True(committed);
        Assert.Equal("v2", await ReadText(Main));
        Assert.Equal(["x.json"], temp.Files("data/games"));
        Assert.Empty(logger.Messages);
    }

    [Fact]
    public async Task A_previous_version_left_behind_does_not_block_the_next_write()
    {
        await files.WriteAsync(Main, Bytes("v1"));
        temp.Write("data/games/x.old.json", "v0");

        await files.WriteAsync(Main, Bytes("v2"));

        Assert.Equal("v2", await ReadText(Main));
        Assert.Equal(["x.json"], temp.Files("data/games"));
    }

    [Fact]
    public async Task Deleting_removes_the_file_with_its_temporary_files_and_tolerates_missing_ones()
    {
        await files.WriteAsync(Main, Bytes("v1"));
        Leave(main: null, old: "v0", @new: "v2-partial");
        await files.DeleteAsync(Main);
        await files.DeleteAsync(Main);
        await files.DeleteAsync(temp.PathOf("missing/x.json"));

        // Nothing comes back: a lone .old would be restored as the main file
        await files.RecoverAsync(Main);
        Assert.Null(await ReadText(Main));
        Assert.Empty(temp.Files("data"));
    }

    /// <summary>
    /// The files a crash leaves behind at each step of a write, and the version recovered.
    /// Only a complete new version which already replaced the main file (or was about to) wins.
    /// </summary>
    [Theory]
    [InlineData("v1", null, "v2-partial", "v1")] // while writing x.new.json
    [InlineData("v1", null, "v2", "v1")] // x.new.json flushed, before x.json was renamed
    [InlineData(null, "v1", "v2", "v2")] // x.json renamed to x.old.json, before x.new.json took its place
    [InlineData("v2", "v1", null, "v2")] // x.new.json renamed to x.json, before x.old.json was deleted
    [InlineData(null, null, "v1-partial", null)] // the first write of a new file
    [InlineData(null, "v1", null, "v1")] // only the previous version is left
    [InlineData("v1", null, null, "v1")] // nothing to recover
    public async Task A_crash_at_any_step_of_a_write_recovers_the_right_version(string? main, string? old, string? @new, string? expected)
    {
        Leave(main, old, @new);

        await files.RecoverAsync(Main);

        Assert.Equal(expected, await ReadText(Main));
        Assert.Equal(expected is null ? [] : ["games/x.json"], temp.Files("data"));
    }

    [Theory]
    [InlineData(null, "v1", "v2", "v2")]
    [InlineData(null, "v1", null, "v1")]
    [InlineData("v2", "v1", null, "v2")]
    public async Task Reading_recovers_an_interrupted_write_first(string? main, string? old, string? @new, string? expected)
    {
        Leave(main, old, @new);

        Assert.Equal(expected, await ReadText(Main));
        Assert.Equal(["x.json"], temp.Files("data/games"));
    }

    [Fact]
    public async Task Recovery_reports_what_it_did()
    {
        Leave(main: null, old: "v1", @new: "v2");

        await files.RecoverAsync(Main);

        Assert.Equal(
            [$"Recovered {Main} from {SafeFile.NewPath(Main)}, left behind by an interrupted write", $"Deleting {SafeFile.OldPath(Main)}, left behind by an interrupted write"],
            logger.Messages);
    }

    /// <summary>
    /// A write which failed after its first rename leaves the last committed version (v0) in x.old.json and a complete v1
    /// in x.new.json. The next write finishes that swap first, and does not lose v1,
    /// whether its own swap fails too or the process stops at that point.
    /// </summary>
    [Theory]
    [InlineData(false, "v1")] // the failed swap is rolled back: v1 stays, as the write reported
    [InlineData(true, "v2")] // the rollback fails too (or the process stops): the complete v2 is recovered
    public async Task A_write_after_a_failed_swap_never_loses_the_last_version(bool rollbackFails, string expected)
    {
        Leave(main: null, old: "v0", @new: "v1");
        // The first move of x.new.json finishes the earlier swap, the second one is the swap of this write
        var swaps = 0;
        var failing = Failing(move: (from, _) => from == "x.new.json" ? ++swaps > 1 : rollbackFails && from == "x.old.json");
        var committed = false;

        await Assert.ThrowsAsync<IOException>(() => time.Complete(failing.WriteAsync(Main, Bytes("v2"), () => committed = true)));

        Assert.False(committed);
        await files.RecoverAsync(Main);
        Assert.Equal(expected, await ReadText(Main));
        Assert.Equal(["x.json"], temp.Files("data/games"));
    }

    [Fact]
    public async Task A_failed_first_write_leaves_no_file()
    {
        var failing = Failing(move: (from, _) => from == "x.new.json");

        await Assert.ThrowsAsync<IOException>(() => time.Complete(failing.WriteAsync(Main, Bytes("v1"))));

        Assert.Null(await ReadText(Main));
        Assert.Empty(temp.Files("data/games"));
    }

    /// <summary>Once the new version is the main file the write is committed, even if the previous version cannot be deleted.</summary>
    [Fact]
    public async Task A_previous_version_which_cannot_be_deleted_does_not_fail_the_write()
    {
        await files.WriteAsync(Main, Bytes("v1"));
        var failing = Failing(delete: name => name == "x.old.json");
        var committed = false;

        await time.Complete(failing.WriteAsync(Main, Bytes("v2"), () => committed = true));

        Assert.True(committed);
        Assert.Equal("v2", File.ReadAllText(Main));
        Assert.Equal(["x.json", "x.old.json"], temp.Files("data/games"));
        Assert.Equal([$"{SafeFile.OldPath(Main)} could not be deleted, it is deleted later"], logger.Messages);

        // The leftover is removed by the next access which can delete it
        Assert.Equal("v2", await ReadText(Main));
        Assert.Equal(["x.json"], temp.Files("data/games"));
    }

    [Fact]
    public async Task A_leftover_which_cannot_be_deleted_does_not_fail_a_read()
    {
        Leave(main: "v1", old: null, @new: "v2-partial");
        var failing = Failing(delete: name => name == "x.new.json");

        Assert.Equal("v1", Encoding.UTF8.GetString((await time.Complete(failing.ReadAsync(Main)))!));
        Assert.Equal(["x.json", "x.new.json"], temp.Files("data/games"));
    }

    /// <summary>The same protocol for a whole folder: the data folder replaced by an import.</summary>
    [Theory]
    [InlineData("v1", null, "v2-partial", "v1")]
    [InlineData(null, "v1", "v2", "v2")]
    [InlineData("v2", "v1", null, "v2")]
    [InlineData(null, null, "v1-partial", null)]
    [InlineData(null, "v1", null, "v1")]
    [InlineData(null, null, null, null)]
    public async Task A_crash_while_replacing_a_folder_recovers_the_right_version(string? main, string? old, string? @new, string? expected)
    {
        if (main is not null) temp.Write("data/settings.json", main);
        if (old is not null) temp.Write("data.import-old/settings.json", old);
        if (@new is not null) temp.Write("data.import-new/settings.json", @new);

        await files.RecoverFolderAsync(temp.Data);

        Assert.Equal(expected, await ReadText(temp.PathOf("data/settings.json")));
        Assert.Equal(expected is null ? [] : ["data/settings.json"], temp.Files());
    }

    [Fact]
    public async Task Folders_made_by_hand_next_to_the_data_folder_are_left_alone()
    {
        temp.Write("data/settings.json", "current");
        temp.Write("data.old/settings.json", "backup");
        temp.Write("data.new/settings.json", "draft");

        await files.RecoverFolderAsync(temp.Data);

        Assert.Equal(["data.new/settings.json", "data.old/settings.json", "data/settings.json"], temp.Files());
    }

    [Fact]
    public async Task A_folder_is_replaced_by_the_one_prepared_next_to_it()
    {
        temp.Write("data.import-new/settings.json", "first");
        await files.ReplaceFolderAsync(temp.Data);
        temp.Write("data.import-new/settings.json", "second");
        await files.ReplaceFolderAsync(temp.Data);

        Assert.Equal(["data/settings.json"], temp.Files());
        Assert.Equal("second", await ReadText(temp.PathOf("data/settings.json")));

        await files.DeleteFolderAsync(temp.Data);
        await files.DiscardFolderAsync(temp.Data);
        Assert.Empty(temp.Files());
    }

    [Fact]
    public async Task A_folder_which_cannot_be_discarded_is_left_for_the_recovery()
    {
        temp.Write("data.import-new/settings.json", "partial");
        using (new FileStream(temp.PathOf("data.import-new/settings.json"), FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            await time.Complete(files.DiscardFolderAsync(SafeFile.NewFolderPath(temp.Data)));
        }

        Assert.Contains("could not be deleted", logger.Messages.Single());
        temp.Write("data/settings.json", "current");
        await files.RecoverFolderAsync(temp.Data);
        Assert.Equal(["data/settings.json"], temp.Files());
    }

    [Fact]
    public async Task A_file_briefly_locked_by_another_process_is_retried()
    {
        await files.WriteAsync(Main, Bytes("v1"));
        var antivirus = new FileStream(Main, FileMode.Open, FileAccess.Read, FileShare.None);

        var write = files.WriteAsync(Main, Bytes("v2"));
        Assert.False(write.IsCompleted);
        time.Advance(FileRetry.Delay);
        Assert.False(write.IsCompleted);

        await antivirus.DisposeAsync();
        await time.Complete(write);
        Assert.Equal("v2", await ReadText(Main));
        Assert.Equal(["x.json"], temp.Files("data/games"));
    }

    [Fact]
    public async Task A_file_locked_for_too_long_fails_the_write_and_keeps_the_last_version()
    {
        await files.WriteAsync(Main, Bytes("v1"));
        var committed = false;
        using (new FileStream(Main, FileMode.Open, FileAccess.Read, FileShare.None))
        {
            await Assert.ThrowsAnyAsync<IOException>(() => time.Complete(files.WriteAsync(Main, Bytes("v2"), () => committed = true)));
        }

        Assert.False(committed);
        await files.RecoverAsync(Main);
        Assert.Equal("v1", await ReadText(Main));
    }

    [Fact]
    public async Task Readers_and_writers_of_a_file_take_turns()
    {
        await files.WriteAsync(Main, Bytes("0"));
        var committed = new List<int>();

        var writes = Enumerable.Range(1, 20).Select(i => Task.Run(() => files.WriteAsync(Main, Bytes(i.ToString()), () => committed.Add(i)))).ToList();
        var reads = Enumerable.Range(1, 20).Select(_ => Task.Run(() => ReadText(Main))).ToList();
        var all = Task.WhenAll(writes.Concat<Task>(reads));
        await time.Complete(all);

        // Every read saw a complete version, and the last version committed is the one on the disk
        Assert.All(reads.Select(r => r.Result), text => Assert.InRange(int.Parse(text!), 0, 20));
        Assert.Equal(20, committed.Count);
        Assert.Equal(committed[^1].ToString(), await ReadText(Main));
    }
}
