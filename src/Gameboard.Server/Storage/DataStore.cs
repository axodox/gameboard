using System.IO.Compression;
using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Templates;

namespace Gameboard.Server.Storage;

/// <summary>
/// The data folder (see <see cref="DataLayout"/>): settings, games, templates and events loaded into memory on start,
/// each saved to its own file after every change, member photos, and the zip export / import of everything.
/// </summary>
public sealed class DataStore
{
    private readonly SafeFile files;
    private readonly TimeProvider time;
    private volatile AppSettings settings = new();

    public DataStore(string folder, TimeProvider time)
    {
        Folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(folder));
        this.time = time;
        files = new SafeFile(time);
        Games = new DocumentCollection<Game>(PathOf(DataLayout.Games), game => game.Id, files);
        Templates = new DocumentCollection<EventTemplate>(PathOf(DataLayout.Templates), template => template.Id, files);
        Events = new DocumentCollection<GameEvent>(PathOf(DataLayout.Events), ev => ev.Id, files);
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
    /// Recovers interrupted writes and imports, then loads everything. A file which cannot be read stops the start
    /// with an <see cref="InvalidDataException"/> naming it: nothing is dropped silently.
    /// </summary>
    public async Task LoadAsync()
    {
        await files.RecoverFolderAsync(Folder);
        Directory.CreateDirectory(Folder);
        await files.RecoverFilesAsync(Folder);

        if (await files.ReadAsync(PathOf(DataLayout.Settings)) is { } content)
            settings = StoredJson.Parse<AppSettings>(content, PathOf(DataLayout.Settings));
        else
            await SaveSettingsAsync(new AppSettings());

        await Games.LoadAsync();
        await Templates.LoadAsync();
        await Events.LoadAsync();

        // Completes an archiving which stopped after the event was saved but before its photos were deleted
        foreach (var archived in Events.All.Where(ev => ev.ArchivedAt is not null)) await Photos.DeleteEventAsync(archived.Id);
    }

    public Task SaveSettingsAsync(AppSettings value) =>
        files.WriteAsync(PathOf(DataLayout.Settings), StoredJson.Serialize(value), () => settings = value);

    /// <summary>
    /// Writes a zip of the data folder to <paramref name="destination"/>. Each file is read under its lock, so a file
    /// being saved meanwhile is exported in one complete version. Archived events have no photos.
    /// </summary>
    public async Task ExportAsync(Stream destination)
    {
        var archivedPhotos = Events.All.Where(ev => ev.ArchivedAt is not null).Select(ev => DataLayout.PhotoFolder(ev.Id) + "/").ToList();
        var paths = Directory.EnumerateFiles(Folder, "*", SearchOption.AllDirectories)
            .Select(path => Path.GetRelativePath(Folder, path).Replace('\\', '/'))
            .Where(path => DataLayout.IsKnown(path) && !archivedPhotos.Any(folder => path.StartsWith(folder, StringComparison.OrdinalIgnoreCase)))
            .Order(StringComparer.Ordinal)
            .ToList();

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
    /// (the website is stopped), then load the store again.
    /// </summary>
    /// <remarks>
    /// Nothing changes unless the whole zip is valid: only the files of <see cref="DataLayout"/>, a settings file, and
    /// documents which load. The zip is extracted next to the data folder (<c>data.new</c>), and swapped in with the
    /// same protocol as a file, so a crash at any point leaves either the old or the new data.
    /// </remarks>
    /// <exception cref="InvalidDataException">The zip is not a valid export.</exception>
    public static async Task ImportAsync(Stream zip, string folder, TimeProvider time)
    {
        folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(folder));
        var entries = ReadExport(zip);
        var files = new SafeFile(time);

        // Finishes or rolls back an earlier import which stopped half way, so data.new is free
        await files.RecoverFolderAsync(folder);
        var staging = SafeFile.NewPath(folder);
        foreach (var (path, content) in entries)
        {
            var target = Path.Combine(staging, path);
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            SafeFile.WriteDurably(target, content);
        }

        try
        {
            await new DataStore(staging, time).LoadAsync();
        }
        catch (InvalidDataException)
        {
            await files.DeleteFolderAsync(staging);
            throw;
        }
        await files.ReplaceFolderAsync(folder);
    }

    /// <summary>The files of an export, validated against <see cref="DataLayout"/>.</summary>
    private static List<(string Path, byte[] Content)> ReadExport(Stream zip)
    {
        using var archive = new ZipArchive(zip, ZipArchiveMode.Read, leaveOpen: true);
        var entries = new List<(string, byte[])>();
        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in archive.Entries)
        {
            var path = entry.FullName.Replace('\\', '/');
            if (path.EndsWith('/')) continue; // folder entries: folders are created for the files
            if (!DataLayout.IsKnown(path)) throw new InvalidDataException($"The zip contains a file which is not part of the data: {entry.FullName}");
            if (!paths.Add(path)) throw new InvalidDataException($"The zip contains {entry.FullName} twice.");

            using var stream = entry.Open();
            using var content = new MemoryStream();
            stream.CopyTo(content);
            entries.Add((path, content.ToArray()));
        }
        if (!paths.Contains(DataLayout.Settings)) throw new InvalidDataException($"The zip has no {DataLayout.Settings}, it is not a Gameboard export.");
        return entries;
    }

    private string PathOf(string relativePath) => Path.Combine(Folder, relativePath);
}
