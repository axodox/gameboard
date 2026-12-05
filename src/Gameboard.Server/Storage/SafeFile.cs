using System.Collections.Concurrent;
using Microsoft.Extensions.Logging.Abstractions;

namespace Gameboard.Server.Storage;

/// <summary>
/// Crash safe file replacement. A new version of <c>x.json</c> is written and flushed to <c>x.new.json</c>, then
/// <c>x.json</c> is renamed to <c>x.old.json</c>, <c>x.new.json</c> to <c>x.json</c>, and <c>x.old.json</c> is deleted.
/// Whenever the process stops, the last complete version can be recovered (<see cref="RecoverAsync(string)"/>).
/// The same protocol replaces a whole folder (the data folder on import), with the siblings
/// <c>data.import-new</c> and <c>data.import-old</c>.
/// </summary>
/// <remarks>
/// Every access to a file goes through a lock per path and first recovers an interrupted write of the file, so a
/// reader never sees a file in the middle of a swap, two writers of the same file do not interleave, and a write
/// always starts from the last complete version. Every step is retried while another process holds the file.
/// A write either commits (the new version is the main file) or changes nothing: a failed swap is rolled back.
/// </remarks>
public sealed class SafeFile
{
    /// <summary>The file system operations of the protocol, for files or for folders (replaceable in tests).</summary>
    internal sealed record Entries(
        Func<string, bool> Exists,
        Action<string> Delete,
        Action<string, string> Move,
        Func<string, string> NewPath,
        Func<string, string> OldPath);

    // A leftover .old next to the main file may survive a failed delete, so the main file replaces it
    internal static readonly Entries FileEntries = new(File.Exists, File.Delete, (from, to) => File.Move(from, to, overwrite: true), NewPath, OldPath);

    // Folder siblings have names nobody gives a copy made by hand (data.old would be a natural backup name)
    private static readonly Entries Folders = new(
        Directory.Exists, folder => Directory.Delete(folder, recursive: true), Directory.Move,
        NewFolderPath, folder => folder + ".import-old");

    private const string NewTag = "new";
    private const string OldTag = "old";

    private readonly FileRetry retry;
    private readonly ILogger logger;
    private readonly Entries files;
    private readonly ConcurrentDictionary<string, SemaphoreSlim> locks = new(StringComparer.OrdinalIgnoreCase);

    public SafeFile(TimeProvider time, ILogger? logger = null) : this(time, logger ?? NullLogger.Instance, FileEntries)
    {
    }

    internal SafeFile(TimeProvider time, ILogger logger, Entries files)
    {
        retry = new FileRetry(time);
        this.logger = logger;
        this.files = files;
    }

    /// <summary>Where the next version is written: <c>x.json</c> → <c>x.new.json</c>.</summary>
    public static string NewPath(string path) => Sibling(path, NewTag);

    /// <summary>Where the previous version is kept during the swap: <c>x.json</c> → <c>x.old.json</c>.</summary>
    public static string OldPath(string path) => Sibling(path, OldTag);

    /// <summary>Where the folder which replaces <paramref name="folder"/> is prepared: <c>data</c> → <c>data.import-new</c>.</summary>
    public static string NewFolderPath(string folder) => folder + ".import-new";

    /// <summary>The main file a temporary file belongs to (<c>x.new.json</c>, <c>x.old.json</c> → <c>x.json</c>), other paths as they are.</summary>
    public static string MainPath(string path)
    {
        var stem = Path.GetFileNameWithoutExtension(path);
        var isTemporary = stem.EndsWith($".{NewTag}", StringComparison.OrdinalIgnoreCase) || stem.EndsWith($".{OldTag}", StringComparison.OrdinalIgnoreCase);
        return isTemporary ? Path.Combine(Path.GetDirectoryName(path)!, stem[..^(NewTag.Length + 1)] + Path.GetExtension(path)) : path;
    }

    /// <summary>
    /// Replaces the file with <paramref name="content"/>. <paramref name="committed"/> runs once the new version is the
    /// main file, before the file is unlocked. If this throws, the file is unchanged and the callback did not run.
    /// </summary>
    /// <param name="committed">Updates an in-memory copy, so copies change in the same order as the file.</param>
    public Task WriteAsync(string path, byte[] content, Action? committed = null) => LockedAsync(path, async () =>
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await RecoverAsync(files, path);
        await retry.RunAsync(() => WriteDurably(files.NewPath(path), new MemoryStream(content)));
        await SwapAsync(files, path);
        committed?.Invoke();
        await DeleteLeftoverAsync(files, files.OldPath(path));
    });

    /// <summary>The current content, null if the file does not exist.</summary>
    public async Task<byte[]?> ReadAsync(string path)
    {
        byte[]? content = null;
        await LockedAsync(path, async () =>
        {
            await RecoverAsync(files, path);
            content = await retry.RunAsync(() => File.Exists(path) ? File.ReadAllBytes(path) : null);
        });
        return content;
    }

    /// <summary>Deletes the file with its temporary files.</summary>
    public Task DeleteAsync(string path) => LockedAsync(path, async () =>
    {
        // The temporary files first: a lone .old would be restored as the main file
        foreach (var file in (string[])[files.NewPath(path), files.OldPath(path), path]) await DeleteIfExistsAsync(files, file);
    });

    public Task DeleteFolderAsync(string folder) => DeleteIfExistsAsync(Folders, folder);

    /// <summary>Deletes a folder which is no longer needed; if that fails, it is only logged (recovery removes it later).</summary>
    public Task DiscardFolderAsync(string folder) => DeleteLeftoverAsync(Folders, folder);

    /// <summary>
    /// Replaces <paramref name="folder"/> with the complete folder prepared at <see cref="NewFolderPath"/>.
    /// If this throws, the folder is unchanged and the prepared one is left in place.
    /// </summary>
    public async Task ReplaceFolderAsync(string folder)
    {
        await SwapAsync(Folders, folder);
        await DeleteLeftoverAsync(Folders, Folders.OldPath(folder));
    }

    /// <summary>Recovers the file from an interrupted write: afterwards it holds the last complete version, if any.</summary>
    public Task RecoverAsync(string path) => LockedAsync(path, () => RecoverAsync(files, path));

    /// <summary>Recovers <paramref name="folder"/> from an interrupted <see cref="ReplaceFolderAsync"/>.</summary>
    public Task RecoverFolderAsync(string folder) => RecoverAsync(Folders, folder);

    /// <summary>Writes and flushes the content to the disk, so it survives a power loss once this returns.</summary>
    public static void WriteDurably(string path, Stream content)
    {
        using var stream = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None);
        content.CopyTo(stream);
        stream.Flush(flushToDisk: true);
    }

    private async Task SwapAsync(Entries entries, string path)
    {
        var old = entries.OldPath(path);
        var replaces = entries.Exists(path);
        if (replaces) await retry.RunAsync(() => entries.Move(path, old));
        try
        {
            await retry.RunAsync(() => entries.Move(entries.NewPath(path), path));
        }
        catch when (replaces)
        {
            // Puts the previous version back, so a failed write changes nothing
            await retry.RunAsync(() => entries.Move(old, path));
            throw;
        }
    }

    private async Task RecoverAsync(Entries entries, string path)
    {
        var (old, @new) = (entries.OldPath(path), entries.NewPath(path));
        if (!entries.Exists(path) && entries.Exists(old))
        {
            // The main version is moved away only after the new one was flushed, so next to an .old the .new is complete
            var restored = entries.Exists(@new) ? @new : old;
            await retry.RunAsync(() => entries.Move(restored, path));
            logger.LogWarning("Recovered {Path} from {Version}, left behind by an interrupted write", path, restored);
        }
        // Whatever is left is either superseded (.old) or a partial write (.new)
        foreach (var leftover in new[] { @new, old }.Where(entries.Exists))
        {
            logger.LogWarning("Deleting {Path}, left behind by an interrupted write", leftover);
            await DeleteLeftoverAsync(entries, leftover);
        }
    }

    private async Task DeleteLeftoverAsync(Entries entries, string path)
    {
        try
        {
            await DeleteIfExistsAsync(entries, path);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            // Harmless where it is: the next access to the file and the recovery on start delete it
            logger.LogWarning(exception, "{Path} could not be deleted, it is deleted later", path);
        }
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
}
