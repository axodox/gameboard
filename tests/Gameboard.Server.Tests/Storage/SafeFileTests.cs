using System.Text;
using Gameboard.Server.Storage;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Storage;

public sealed class SafeFileTests : IDisposable
{
    private readonly TempFolder temp = new();
    private readonly FakeTimeProvider time = new();
    private readonly SafeFile files;

    public SafeFileTests() => files = new SafeFile(time);

    public void Dispose() => temp.Dispose();

    private string Main => temp.PathOf("data/games/x.json");

    private static byte[] Bytes(string text) => Encoding.UTF8.GetBytes(text);

    private async Task<string?> ReadText(string path) =>
        await files.ReadAsync(path) is { } content ? Encoding.UTF8.GetString(content) : null;

    [Fact]
    public void Temporary_files_sit_next_to_the_main_one()
    {
        Assert.Equal(temp.PathOf("data/games/x.new.json"), SafeFile.NewPath(Main));
        Assert.Equal(temp.PathOf("data/games/x.old.json"), SafeFile.OldPath(Main));
        Assert.Equal(temp.PathOf("data.new"), SafeFile.NewPath(temp.Data));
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
    public async Task Deleting_removes_the_file_and_tolerates_missing_ones()
    {
        await files.WriteAsync(Main, Bytes("v1"));
        await files.DeleteAsync(Main);
        await files.DeleteAsync(Main);
        await files.DeleteAsync(temp.PathOf("missing/x.json"));

        Assert.Null(await ReadText(Main));
        Assert.Empty(temp.Files("data"));
    }

    /// <summary>
    /// The files a crash leaves behind at each step of a write (null: no such file), and the version recovered.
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
        if (main is not null) temp.Write("data/games/x.json", main);
        if (old is not null) temp.Write("data/games/x.old.json", old);
        if (@new is not null) temp.Write("data/games/x.new.json", @new);
        temp.Write("data/settings.new.json", "partial settings");

        await files.RecoverFilesAsync(temp.Data);

        Assert.Equal(expected, await ReadText(Main));
        Assert.Equal(expected is null ? [] : ["games/x.json"], temp.Files("data"));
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
        if (old is not null) temp.Write("data.old/settings.json", old);
        if (@new is not null) temp.Write("data.new/settings.json", @new);

        await files.RecoverFolderAsync(temp.Data);

        Assert.Equal(expected, await ReadText(temp.PathOf("data/settings.json")));
        Assert.Equal(expected is null ? [] : ["data/settings.json"], temp.Files());
    }

    [Fact]
    public async Task A_folder_is_replaced_by_the_one_prepared_next_to_it()
    {
        temp.Write("data.new/settings.json", "first");
        await files.ReplaceFolderAsync(temp.Data);
        temp.Write("data.new/settings.json", "second");
        temp.Write("data.old/settings.json", "left behind");
        await files.ReplaceFolderAsync(temp.Data);

        Assert.Equal(["data/settings.json"], temp.Files());
        Assert.Equal("second", await ReadText(temp.PathOf("data/settings.json")));

        await files.DeleteFolderAsync(temp.Data);
        Assert.Empty(temp.Files());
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
        using (new FileStream(Main, FileMode.Open, FileAccess.Read, FileShare.None))
        {
            await Assert.ThrowsAnyAsync<IOException>(() => time.Complete(files.WriteAsync(Main, Bytes("v2"))));
        }

        await files.RecoverFilesAsync(temp.Data);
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
