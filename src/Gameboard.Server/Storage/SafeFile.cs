using System.Collections.Concurrent;

namespace Gameboard.Server.Storage;

/// <summary>
/// Crash safe file replacement. A new version of <c>x.json</c> is written and flushed to <c>x.new.json</c>, then
/// <c>x.json</c> is renamed to <c>x.old.json</c>, <c>x.new.json</c> to <c>x.json</c>, and <c>x.old.json</c> is deleted.
/// Whenever the process stops, the last complete version can be recovered (<see cref="RecoverFilesAsync"/>).
/// The same protocol replaces a whole folder (the data folder on import).
/// </summary>
/// <remarks>
/// Every access to a file goes through a lock per path, so a reader never sees a file in the middle of a swap,
/// and two writers of the same file do not interleave. Every step is retried while another process holds the file.
/// </remarks>
public sealed class SafeFile(TimeProvider time)
{
    private const string NewTag = "new";
    private const string OldTag = "old";

    private static readonly Entries Files = new(File.Exists, File.Delete, (from, to) => File.Move(from, to));
    private static readonly Entries Folders = new(Directory.Exists, folder => Directory.Delete(folder, recursive: true), Directory.Move);

    private readonly FileRetry retry = new(time);
    private readonly ConcurrentDictionary<string, SemaphoreSlim> locks = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Where the next version is written: <c>x.json</c> → <c>x.new.json</c>, <c>data</c> → <c>data.new</c>.</summary>
    public static string NewPath(string path) => Sibling(path, NewTag);

    /// <summary>Where the previous version is kept during the swap: <c>x.json</c> → <c>x.old.json</c>.</summary>
    public static string OldPath(string path) => Sibling(path, OldTag);

    /// <summary>Replaces the file with <paramref name="content"/>; <paramref name="committed"/> runs before the file is unlocked.</summary>
    /// <param name="committed">Updates an in-memory copy, so copies change in the same order as the file.</param>
    public Task WriteAsync(string path, byte[] content, Action? committed = null) => LockedAsync(path, async () =>
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await retry.RunAsync(() => WriteDurably(NewPath(path), content));
        await SwapAsync(Files, path);
        committed?.Invoke();
    });

    /// <summary>The current content, null if the file does not exist.</summary>
    public async Task<byte[]?> ReadAsync(string path)
    {
        byte[]? content = null;
        await LockedAsync(path, async () => content = await retry.RunAsync(() => File.Exists(path) ? File.ReadAllBytes(path) : null));
        return content;
    }

    public Task DeleteAsync(string path) => LockedAsync(path, () => DeleteIfExistsAsync(Files, path));

    public Task DeleteFolderAsync(string folder) => DeleteIfExistsAsync(Folders, folder);

    /// <summary>Replaces <paramref name="folder"/> with the complete folder prepared at <see cref="NewPath"/>.</summary>
    public Task ReplaceFolderAsync(string folder) => SwapAsync(Folders, folder);

    /// <summary>Recovers the files of <paramref name="folder"/> (and its subfolders) from interrupted writes.</summary>
    public async Task RecoverFilesAsync(string folder)
    {
        var interrupted = Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories)
            .Select(MainPath)
            .OfType<string>()
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        foreach (var path in interrupted) await RecoverAsync(Files, path);
    }

    /// <summary>Recovers <paramref name="folder"/> from an interrupted <see cref="ReplaceFolderAsync"/>.</summary>
    public Task RecoverFolderAsync(string folder) => RecoverAsync(Folders, folder);

    /// <summary>Writes and flushes the content to the disk, so it survives a power loss once this returns.</summary>
    public static void WriteDurably(string path, byte[] content)
    {
        using var stream = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None);
        stream.Write(content);
        stream.Flush(flushToDisk: true);
    }

    private async Task SwapAsync(Entries entries, string path)
    {
        var old = OldPath(path);
        await DeleteIfExistsAsync(entries, old); // left behind by a delete which failed earlier
        if (entries.Exists(path)) await retry.RunAsync(() => entries.Move(path, old));
        await retry.RunAsync(() => entries.Move(NewPath(path), path));
        await DeleteIfExistsAsync(entries, old);
    }

    private async Task RecoverAsync(Entries entries, string path)
    {
        var (old, @new) = (OldPath(path), NewPath(path));
        if (!entries.Exists(path))
        {
            // The main version is moved away only after the new one was flushed, so next to an .old the .new is complete
            if (entries.Exists(old) && entries.Exists(@new)) await retry.RunAsync(() => entries.Move(@new, path));
            else if (entries.Exists(old)) await retry.RunAsync(() => entries.Move(old, path));
        }
        // Whatever is left is either superseded (.old) or a partial write (.new)
        await DeleteIfExistsAsync(entries, @new);
        await DeleteIfExistsAsync(entries, old);
    }

    private Task DeleteIfExistsAsync(Entries entries, string path) => retry.RunAsync(() =>
    {
        if (entries.Exists(path)) entries.Delete(path);
    });

    private async Task LockedAsync(string path, Func<Task> action)
    {
        var gate = locks.GetOrAdd(Path.GetFullPath(path), _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync();
        try
        {
            await action();
        }
        finally
        {
            gate.Release();
        }
    }

    private static string Sibling(string path, string tag) =>
        Path.Combine(Path.GetDirectoryName(path)!, $"{Path.GetFileNameWithoutExtension(path)}.{tag}{Path.GetExtension(path)}");

    /// <summary>The main file a temporary file (<c>x.new.json</c>, <c>x.old.json</c>) belongs to, null for other files.</summary>
    private static string? MainPath(string path)
    {
        var stem = Path.GetFileNameWithoutExtension(path);
        var isTemporary = stem.EndsWith($".{NewTag}", StringComparison.OrdinalIgnoreCase) || stem.EndsWith($".{OldTag}", StringComparison.OrdinalIgnoreCase);
        return isTemporary ? Path.Combine(Path.GetDirectoryName(path)!, stem[..^(NewTag.Length + 1)] + Path.GetExtension(path)) : null;
    }

    /// <summary>The same protocol works on files and on folders.</summary>
    private sealed record Entries(Func<string, bool> Exists, Action<string> Delete, Action<string, string> Move);
}
