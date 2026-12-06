using System.IO.Compression;
using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Templates;

namespace Gameboard.Server.Storage;

/// <summary>
/// The data folder (see <see cref="DataLayout"/>): settings, games, templates and events loaded into memory on start,
/// each saved to its own file after every change, member photos, and the zip export / import of everything.
/// </summary>
/// <remarks>
/// A loaded store keeps the folder locked (<c>data.lock</c> next to it) until it is disposed, so a second Gameboard
/// cannot recover, overwrite or import over the files of a running one.
/// </remarks>
public sealed class DataStore : IDisposable
{
    /// <summary>The largest file an import accepts (uncompressed).</summary>
    public const long MaxImportFileBytes = 64L << 20;

    /// <summary>The most data an import accepts in all (uncompressed).</summary>
    public const long MaxImportBytes = 1L << 30;

    private readonly SafeFile files;
    private readonly FileRetry retry;
    private readonly TimeProvider time;
    private readonly Func<string, string> nameOf;
    private readonly SemaphoreSlim settingsGate = new(1, 1);
    private volatile AppSettings settings = new();
    private FileStream? folderLock;

    public DataStore(string folder, TimeProvider time, ILogger? logger = null) : this(folder, time, logger, path => path)
    {
    }

    /// <param name="nameOf">How errors name a file: its full path, or its path in an imported zip.</param>
    private DataStore(string folder, TimeProvider time, ILogger? logger, Func<string, string> nameOf)
    {
        Folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(folder));
        this.time = time;
        this.nameOf = nameOf;
        retry = new FileRetry(time);
        files = new SafeFile(time, logger);
        Games = new DocumentCollection<Game>(PathOf(DataLayout.Games), game => game.Id, files, nameOf);
        Templates = new DocumentCollection<EventTemplate>(PathOf(DataLayout.Templates), template => template.Id, files, nameOf);
        Events = new DocumentCollection<GameEvent>(PathOf(DataLayout.Events), ev => ev.Id, files, nameOf);
        Photos = new PhotoStore(Folder, files);
    }

    /// <summary>The data folder unless the configuration names another one: the user's local app data.</summary>
    public static string DefaultFolder { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Gameboard", "data");

    public string Folder { get; }
    public DocumentCollection<Game> Games { get; }
    public DocumentCollection<EventTemplate> Templates { get; }
    public DocumentCollection<GameEvent> Events { get; }
    public PhotoStore Photos { get; }
    public AppSettings Settings => settings;

    /// <summary>
    /// Locks the folder, recovers interrupted writes and imports, then loads everything. Call it once.
    /// A file which cannot be read stops the start with an <see cref="InvalidDataException"/> naming it:
    /// nothing is dropped silently.
    /// </summary>
    /// <exception cref="DataFolderInUseException">Another Gameboard uses the folder.</exception>
    public async Task LoadAsync()
    {
        folderLock = await LockAsync(Folder, retry);
        try
        {
            await files.RecoverFolderAsync(Folder);
            Directory.CreateDirectory(Folder);
            foreach (var path in DataFiles()) await files.RecoverAsync(PathOf(path));
            await ReadAsync();

            // Completes an archiving which stopped after the event was saved but before its photos were deleted
            foreach (var archived in Events.All.Where(ev => ev.ArchivedAt is not null)) await Photos.DeleteEventAsync(archived.Id);
        }
        catch
        {
            // Leaves the folder free for the next attempt
            Dispose();
            throw;
        }
    }

    /// <summary>Unlocks the folder.</summary>
    public void Dispose() => folderLock?.Dispose();

    /// <summary>
    /// Saves the settings <paramref name="change"/> makes of the current ones. Updates run one at a time, so two of
    /// them (setting the admin PIN in two browsers) cannot both start from the same settings.
    /// If <paramref name="change"/> throws, nothing is saved.
    /// </summary>
    public async Task UpdateSettingsAsync(Func<AppSettings, AppSettings> change)
    {
        await settingsGate.WaitAsync();
        try
        {
            await SaveSettingsAsync(change(settings));
        }
        finally
        {
            settingsGate.Release();
        }
    }

    /// <summary>Writes the settings. Only <see cref="UpdateSettingsAsync"/> (one update at a time) and the first load call it.</summary>
    private Task SaveSettingsAsync(AppSettings value) =>
        files.WriteAsync(PathOf(DataLayout.Settings), StoredJson.Serialize(value), () => settings = value);

    /// <summary>A file of the <see cref="DataLayout.Certificates"/> folder, null if there is none.</summary>
    public Task<byte[]?> ReadCertificateAsync(string fileName) => files.ReadAsync(PathOf(DataLayout.Certificate(fileName)));

    public Task SaveCertificateAsync(string fileName, byte[] content) => files.WriteAsync(PathOf(DataLayout.Certificate(fileName)), content);

    /// <summary>The full path of a certificate file (errors name it).</summary>
    public string CertificatePath(string fileName) => PathOf(DataLayout.Certificate(fileName));

    /// <summary>
    /// Writes a zip of the data folder to <paramref name="destination"/>. Each file is read under its lock, so a file
    /// being saved meanwhile is exported in one complete version. Archived events have no photos.
    /// </summary>
    public async Task ExportAsync(Stream destination)
    {
        var archivedPhotos = Events.All.Where(ev => ev.ArchivedAt is not null).Select(ev => DataLayout.PhotoFolder(ev.Id) + "/").ToList();
        var paths = DataFiles().Where(path => !archivedPhotos.Any(folder => path.StartsWith(folder, StringComparison.OrdinalIgnoreCase)));

        await using var zip = new ZipArchive(destination, ZipArchiveMode.Create, leaveOpen: true);
        foreach (var path in paths)
        {
            // A photo deleted since the folder was listed is no longer part of the data
            if (await files.ReadAsync(PathOf(path)) is not { } content) continue;
            var entry = zip.CreateEntry(path, CompressionLevel.Optimal);
            entry.LastWriteTime = time.GetLocalNow();
            await using var stream = await entry.OpenAsync();
            await stream.WriteAsync(content);
        }
    }

    /// <summary>
    /// Replaces the data folder with the content of an export. Run it while no <see cref="DataStore"/> uses the folder
    /// (the website is stopped), then load a new store.
    /// </summary>
    /// <remarks>
    /// Nothing changes unless the whole zip is valid: only the files of <see cref="DataLayout"/> within the size limits
    /// (<see cref="MaxImportFileBytes"/>, <see cref="MaxImportBytes"/>), a settings file, and documents which load.
    /// The zip is extracted next to the data folder (<see cref="SafeFile.NewFolderPath"/>), and swapped in with the
    /// same protocol as a file, so a crash at any point leaves either the old or the new data.
    /// </remarks>
    /// <exception cref="InvalidDataException">The zip is not a valid export.</exception>
    /// <exception cref="DataFolderInUseException">A store uses the folder.</exception>
    /// <exception cref="IOException">The files could not be written or swapped in; the data folder is unchanged.</exception>
    public static Task ImportAsync(Stream zip, string folder, TimeProvider time, ILogger? logger = null) =>
        ImportAsync(zip, folder, time, logger, MaxImportFileBytes, MaxImportBytes);

    /// <summary><see cref="ImportAsync(Stream, string, TimeProvider, ILogger?)"/> with other size limits (tests).</summary>
    internal static async Task ImportAsync(Stream zip, string folder, TimeProvider time, ILogger? logger, long maxFileBytes, long maxBytes)
    {
        folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(folder));
        using var folderLock = await LockAsync(folder, new FileRetry(time));
        using var archive = new ZipArchive(zip, ZipArchiveMode.Read, leaveOpen: true);
        var entries = ExportEntries(archive, maxFileBytes, maxBytes);
        var files = new SafeFile(time, logger);

        // Finishes or rolls back an earlier import which stopped half way, so the staging folder is free
        await files.RecoverFolderAsync(folder);
        var staging = SafeFile.NewFolderPath(folder);
        try
        {
            foreach (var (path, entry) in entries)
            {
                var target = Path.Combine(staging, path);
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                await using var content = await entry.OpenAsync();
                SafeFile.WriteDurably(target, content);
            }

            // Errors name the files as they are in the zip: the staging folder is gone by the time someone reads them
            await new DataStore(staging, time, logger, path => $"{Path.GetRelativePath(staging, path).Replace('\\', '/')} in the zip").ReadAsync();
            await files.ReplaceFolderAsync(folder);
        }
        catch
        {
            await files.DiscardFolderAsync(staging);
            throw;
        }
    }

    /// <summary>Reads the settings (created with the defaults if there are none) and the documents.</summary>
    private async Task ReadAsync()
    {
        if (await files.ReadAsync(PathOf(DataLayout.Settings)) is { } content)
            settings = StoredJson.Parse<AppSettings>(content, nameOf(PathOf(DataLayout.Settings)));
        else
            await SaveSettingsAsync(new AppSettings());

        await Games.LoadAsync();
        await Templates.LoadAsync();
        await Events.LoadAsync();
    }

    /// <summary>
    /// The data files as paths relative to the folder, sorted. A file caught in the middle of a write is listed by its
    /// main path; temporary files of other files and files outside the layout are left out.
    /// </summary>
    private List<string> DataFiles() => Directory.EnumerateFiles(Folder, "*", SearchOption.AllDirectories)
        .Select(path => Path.GetRelativePath(Folder, SafeFile.MainPath(path)).Replace('\\', '/'))
        .Where(DataLayout.IsKnown)
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .Order(StringComparer.Ordinal)
        .ToList();

    /// <summary>The files of an export, checked against <see cref="DataLayout"/> and the size limits before anything is written.</summary>
    private static List<(string Path, ZipArchiveEntry Entry)> ExportEntries(ZipArchive archive, long maxFileBytes, long maxBytes)
    {
        var entries = new List<(string, ZipArchiveEntry)>();
        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long total = 0;
        foreach (var entry in archive.Entries)
        {
            var path = entry.FullName.Replace('\\', '/');
            if (path.EndsWith('/')) continue; // folder entries: folders are created for the files
            if (!DataLayout.IsKnown(path)) throw new InvalidDataException($"The zip contains a file which is not part of the data: {entry.FullName}");
            if (!paths.Add(path)) throw new InvalidDataException($"The zip contains {entry.FullName} twice.");

            // A small zip may unpack to gigabytes; reading an entry stops at its declared size, so that is checked
            total += entry.Length;
            if (entry.Length > maxFileBytes || total > maxBytes)
                throw new InvalidDataException($"The zip is too large to be an export ({entry.FullName}: {entry.Length} bytes, at most {maxFileBytes} bytes per file and {maxBytes} bytes in all).");
            entries.Add((path, entry));
        }
        if (!paths.Contains(DataLayout.Settings)) throw new InvalidDataException($"The zip has no {DataLayout.Settings}, it is not a Gameboard export.");
        return entries;
    }

    /// <summary>Keeps every other Gameboard away from the folder while the returned file is open (it is deleted on close).</summary>
    private static async Task<FileStream> LockAsync(string folder, FileRetry retry)
    {
        var path = folder + ".lock";
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        try
        {
            return await retry.RunAsync(() => new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, bufferSize: 1, FileOptions.DeleteOnClose));
        }
        catch (IOException exception)
        {
            throw new DataFolderInUseException(folder, exception);
        }
    }

    /// <summary>The full path of a data file, with the separators of the system (logs and errors name it).</summary>
    private string PathOf(string relativePath) => Path.GetFullPath(relativePath, Folder);
}
