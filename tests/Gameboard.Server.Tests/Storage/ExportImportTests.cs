using System.IO.Compression;
using System.Text;
using System.Text.Json;
using Gameboard.Domain;
using Gameboard.Server.Storage;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Storage;

public sealed class ExportImportTests : IDisposable
{
    private readonly TempFolder temp = new();
    private readonly FakeTimeProvider time = new(Sample.T0);
    private readonly Dictionary<string, DataStore> running = [];

    public void Dispose()
    {
        foreach (var store in running.Values) store.Dispose();
        temp.Dispose();
    }

    private string Other => temp.PathOf("other");

    /// <summary>Starts a store on the folder, as after a (re)start: the previous one is stopped.</summary>
    private async Task<DataStore> Start(string folder)
    {
        Stop(folder);
        var store = running[folder] = new DataStore(folder, time);
        await store.LoadAsync();
        return store;
    }

    private void Stop(string folder)
    {
        if (running.Remove(folder, out var store)) store.Dispose();
    }

    /// <summary>Imports like the desktop app: the website (its store) is stopped first.</summary>
    private Task Import(Stream zip, string folder)
    {
        Stop(folder);
        return DataStore.ImportAsync(zip, folder, time);
    }

    private static string EntryText(Stream zip, string name)
    {
        using var archive = new ZipArchive(zip, ZipArchiveMode.Read, leaveOpen: true);
        using var reader = new StreamReader(archive.GetEntry(name)!.Open());
        var text = reader.ReadToEnd();
        zip.Position = 0;
        return text;
    }

    private static string Json<T>(T value) => JsonSerializer.Serialize(value, DomainJson.Options);

    private static async Task<MemoryStream> Export(DataStore store)
    {
        var zip = new MemoryStream();
        await store.ExportAsync(zip);
        zip.Position = 0;
        return zip;
    }

    private static List<string> EntryNames(Stream zip)
    {
        using var archive = new ZipArchive(zip, ZipArchiveMode.Read, leaveOpen: true);
        var names = archive.Entries.Select(e => e.FullName).ToList();
        zip.Position = 0;
        return names;
    }

    private static MemoryStream Zip(params (string Name, string Content)[] entries)
    {
        var zip = new MemoryStream();
        using (var archive = new ZipArchive(zip, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, content) in entries)
            {
                // With a byte order mark, like files saved by Notepad
                using var writer = new StreamWriter(archive.CreateEntry(name).Open(), Encoding.UTF8);
                writer.Write(content);
            }
        }
        zip.Position = 0;
        return zip;
    }

    /// <summary>A store with settings, a game, a template, an event with photos and a certificate.</summary>
    private async Task<(DataStore Store, Domain.Events.GameEvent Event)> Filled(string folder)
    {
        var store = await Start(folder);
        await store.UpdateSettingsAsync(settings => settings with { Port = 8443, AdminPinHash = "admin-hash", DefaultLanguage = Language.Hu });
        var game = Sample.Game();
        await store.Games.SaveAsync(game);
        await store.Templates.SaveAsync(Sample.Template(game));
        var ev = Sample.PlayedEvent(game);
        await store.Events.SaveAsync(ev);
        await store.Photos.SaveAsync(ev.Id, ev.Teams[0].Members[0].Id, [0xFF, 0xD8, 0xFF, 1]);
        await store.Photos.SaveAsync(ev.Id, ev.Teams[1].Members[0].Id, [0xFF, 0xD8, 0xFF, 2]);
        Directory.CreateDirectory(Path.Combine(folder, "certificates"));
        File.WriteAllBytes(Path.Combine(folder, "certificates", "root.pfx"), [7, 7, 7]);
        return (store, ev);
    }

    [Fact]
    public async Task Export_then_import_gives_the_same_data()
    {
        var (store, ev) = await Filled(temp.Data);

        using var zip = await Export(store);
        await Import(zip, Other);
        var imported = await Start(Other);

        Assert.Equal(store.Settings, imported.Settings);
        Assert.Equal(Json(store.Games.All), Json(imported.Games.All));
        Assert.Equal(Json(store.Templates.All), Json(imported.Templates.All));
        Assert.Equal(Json(ev), Json(imported.Events.Find(ev.Id)));
        Assert.Equal([0xFF, 0xD8, 0xFF, 1], await imported.Photos.ReadAsync(ev.Id, ev.Teams[0].Members[0].Id));
        Assert.Equal([7, 7, 7], File.ReadAllBytes(Path.Combine(Other, "certificates", "root.pfx")));
        Assert.Equal(temp.Files("data"), temp.Files("other"));
        Assert.False(Directory.Exists(SafeFile.NewFolderPath(Other)));
    }

    [Fact]
    public async Task The_export_contains_only_the_data_files()
    {
        var (store, ev) = await Filled(temp.Data);
        temp.Write("data/notes.txt", "notes");
        temp.Write("data/games/readme.json", "{}");
        temp.Write($"data/games/{Guid.NewGuid()}.new.json", "partial");

        using var zip = await Export(store);

        var game = store.Games.All.Single().Id;
        var template = store.Templates.All.Single().Id;
        string[] photos = [$"photos/{ev.Id}/{ev.Teams[0].Members[0].Id}.jpg", $"photos/{ev.Id}/{ev.Teams[1].Members[0].Id}.jpg"];
        Assert.Equal(
            new[] { "certificates/root.pfx", $"events/{ev.Id}.json", $"games/{game}.json" }
                .Concat(photos.Order(StringComparer.Ordinal))
                .Concat(["settings.json", $"templates/{template}.json"]),
            EntryNames(zip));
        using var archive = new ZipArchive(zip);
        Assert.All(archive.Entries, entry => Assert.Equal(time.GetLocalNow().DateTime, entry.LastWriteTime.DateTime));
    }

    [Fact]
    public async Task Archived_events_are_exported_without_photos()
    {
        var (store, ev) = await Filled(temp.Data);
        var archived = Sample.PlayedEvent();
        archived.RemoveItem(archived.Matches.Last().Id);
        archived.Finish(Sample.T0.AddHours(1));
        await store.Photos.SaveAsync(archived.Id, archived.Teams[0].Members[0].Id, [1]);
        archived.Archive(Sample.T0.AddHours(2));
        await store.Events.SaveAsync(archived);

        // The photos are still on the disk (archiving deletes them after saving the event), the export leaves them out
        using var zip = await Export(store);
        var names = EntryNames(zip);
        Assert.Contains($"events/{archived.Id}.json", names);
        Assert.DoesNotContain(names, name => name.StartsWith($"photos/{archived.Id}"));
        Assert.Equal(2, names.Count(name => name.StartsWith($"photos/{ev.Id}/")));

        await Import(zip, Other);
        Assert.Null((await Start(Other)).Events.Find(archived.Id)!.Teams[0].Members[0].Picture);
    }

    [Fact]
    public async Task A_photo_deleted_during_the_export_is_left_out()
    {
        var (store, ev) = await Filled(temp.Data);
        var (anna, gergo) = (ev.Teams[0].Members[0].Id, ev.Teams[1].Members[0].Id);

        // The deletion waits for a scanner holding the photo, and the export reaches the photo meanwhile
        var scanner = new FileStream(Path.Combine(temp.Data, DataLayout.Photo(ev.Id, anna)), FileMode.Open, FileAccess.Read, FileShare.Read);
        var delete = store.Photos.DeleteAsync(ev.Id, anna);
        var zip = new MemoryStream();
        var export = store.ExportAsync(zip);
        Assert.False(delete.IsCompleted);
        await scanner.DisposeAsync();
        await time.Complete(Task.WhenAll(delete, export));

        zip.Position = 0;
        var names = EntryNames(zip);
        Assert.DoesNotContain(DataLayout.Photo(ev.Id, anna), names);
        Assert.Contains(DataLayout.Photo(ev.Id, gergo), names);
    }

    [Fact]
    public async Task Import_replaces_everything()
    {
        var (store, ev) = await Filled(temp.Data);
        var (previous, previousEvent) = await Filled(Other);
        temp.Write("other/notes.txt", "kept by hand");

        using var zip = await Export(store);
        await Import(zip, Other);
        var imported = await Start(Other);

        Assert.Null(imported.Games.Find(previous.Games.All.Single().Id));
        Assert.Null(imported.Events.Find(previousEvent.Id));
        Assert.NotNull(imported.Events.Find(ev.Id));
        Assert.Equal(temp.Files("data"), temp.Files("other"));
        Assert.Equal(["data", "other"], Directory.EnumerateDirectories(temp.Root).Select(Path.GetFileName).Order());
    }

    [Fact]
    public async Task Zips_from_other_tools_with_folder_entries_and_backslashes_are_imported()
    {
        var game = Sample.Game();
        using var zip = Zip(("games/", ""), ($"games\\{game.Id}.json", Json(game)), ("settings.json", "{ \"port\": 9000 }"));

        await Import(zip, Other);

        var imported = await Start(Other);
        Assert.Equal(9000, imported.Settings.Port);
        Assert.Equal(game.Name, imported.Games.Find(game.Id)!.Name);
    }

    public static TheoryData<string, string[]> InvalidZips()
    {
        var id = Guid.NewGuid();
        const string settings = "settings.json";
        return new TheoryData<string, string[]>
        {
            { "../outside.json", [settings, "../outside.json"] },
            { "games/../../outside.json", [settings, "games/../../outside.json"] },
            { "/settings.json", ["/settings.json"] },
            { "C:/Windows/evil.dll", [settings, "C:/Windows/evil.dll"] },
            { "certificates/..", [settings, "certificates/.."] },
            { "certificates/run.exe", [settings, "certificates/run.exe"] },
            { "notes.txt", [settings, "notes.txt"] },
            { "games/platformer.json", [settings, "games/platformer.json"] },
            { $"photos/{id}/{id}.png", [settings, $"photos/{id}/{id}.png"] },
            { $"games/{id}.json", [settings, $"games/{id}.json"] }, // not a game: see below
            { "twice", [settings, settings] },
            { "no settings.json", [$"games/{id}.json"] }
        };
    }

    [Theory]
    [MemberData(nameof(InvalidZips))]
    public async Task Invalid_zips_are_rejected_and_change_nothing(string reason, string[] entries)
    {
        var (store, _) = await Filled(temp.Data);
        var before = temp.Files("data");
        using var zip = Zip(entries.Select(name => (name, name.EndsWith(".json") ? (name == "settings.json" ? "{}" : "{ broken") : "x")).ToArray());

        var error = await Assert.ThrowsAsync<InvalidDataException>(() => Import(zip, temp.Data));

        Assert.False(string.IsNullOrEmpty(error.Message), reason);
        Assert.Equal(before, temp.Files("data"));
        Assert.Equal(["data"], Directory.EnumerateDirectories(temp.Root).Select(Path.GetFileName));
        Assert.Equal(store.Settings, (await Start(temp.Data)).Settings);
    }

    [Fact]
    public async Task A_file_which_is_not_a_zip_is_rejected()
    {
        using var notZip = new MemoryStream(Encoding.UTF8.GetBytes("This is not a zip"));
        await Assert.ThrowsAsync<InvalidDataException>(() => Import(notZip, Other));
        Assert.False(Directory.Exists(Other));
    }

    [Fact]
    public async Task An_earlier_import_which_stopped_half_way_is_cleaned_up_first()
    {
        var (store, _) = await Filled(temp.Data);
        temp.Write("other/settings.json", "{}");
        temp.Write("other.import-new/games/partial.json", "partial");

        using var zip = await Export(store);
        await Import(zip, Other);

        Assert.Equal(temp.Files("data"), temp.Files("other"));
        Assert.False(Directory.Exists(SafeFile.NewFolderPath(Other)));
    }

    [Fact]
    public async Task A_document_saved_during_the_export_is_exported_complete()
    {
        var (store, ev) = await Filled(temp.Data);
        var file = Path.Combine(temp.Data, "events", $"{ev.Id}.json");

        // A scanner holds the event file, so the save waits half way, and the export reaches the event meanwhile
        var scanner = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
        ev.Name = "Saved during the export";
        var save = store.Events.SaveAsync(ev);
        var zip = new MemoryStream();
        var export = store.ExportAsync(zip);
        Assert.False(save.IsCompleted || export.IsCompleted);
        await scanner.DisposeAsync();
        await time.Complete(Task.WhenAll(save, export));

        zip.Position = 0;
        Assert.Contains("Saved during the export", EntryText(zip, $"events/{ev.Id}.json"));
    }

    [Fact]
    public async Task A_document_left_half_swapped_is_still_exported()
    {
        var (store, ev) = await Filled(temp.Data);
        var file = Path.Combine(temp.Data, "events", $"{ev.Id}.json");

        // A save whose swap failed and could not be rolled back: the complete new version waits in x.new.json
        File.Move(file, SafeFile.OldPath(file));
        ev.Name = "The new version";
        File.WriteAllBytes(SafeFile.NewPath(file), StoredJson.Serialize(ev));
        using var zip = await Export(store);

        Assert.Contains("The new version", EntryText(zip, $"events/{ev.Id}.json"));
        Assert.Equal(1, EntryNames(zip).Count(name => name.StartsWith("events/")));
    }

    [Theory]
    [InlineData("{ \"name\": ", "cannot be read")]
    [InlineData("{ \"id\": \"2b3c4d5e-0000-0000-0000-000000000009\", \"name\": \"Game\" }", "contains another id")]
    public async Task A_document_which_does_not_load_is_named_as_it_is_in_the_zip(string content, string problem)
    {
        var id = Guid.NewGuid();
        using var zip = Zip(("settings.json", "{}"), ($"games/{id}.json", content));

        var error = await Assert.ThrowsAsync<InvalidDataException>(() => Import(zip, Other));

        Assert.StartsWith($"games/{id}.json in the zip {problem}", error.Message);
        Assert.False(Directory.Exists(SafeFile.NewFolderPath(Other)));
    }

    /// <summary>A small zip may unpack to gigabytes (a zip bomb), so the sizes are checked before anything is written.</summary>
    [Theory]
    [InlineData(100, 1000)] // one file over the limit
    [InlineData(1000, 125)] // all files together over the limit
    public async Task Zips_which_unpack_to_too_much_data_are_rejected(long maxFileBytes, long maxBytes)
    {
        using var zip = Zip(("settings.json", "{}"), ("certificates/root.pfx", new string('0', 120)));

        var error = await Assert.ThrowsAsync<InvalidDataException>(() => DataStore.ImportAsync(zip, Other, time, null, maxFileBytes, maxBytes));

        Assert.Contains("certificates/root.pfx", error.Message);
        Assert.False(Directory.Exists(Other) || Directory.Exists(SafeFile.NewFolderPath(Other)));
        Assert.True(DataStore.MaxImportFileBytes < DataStore.MaxImportBytes);
    }

    [Fact]
    public async Task An_import_which_cannot_swap_the_folder_changes_nothing()
    {
        var (store, _) = await Filled(temp.Data);
        using var zip = await Export(store);
        var (_, previousEvent) = await Filled(Other);
        Stop(Other);
        var before = temp.Files("other");

        // A console window or an editor keeps a file of the data folder open for longer than the retries wait
        using (new FileStream(Path.Combine(Other, "settings.json"), FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            await Assert.ThrowsAnyAsync<IOException>(() => time.Complete(DataStore.ImportAsync(zip, Other, time)));
        }

        Assert.Equal(before, temp.Files("other"));
        Assert.Equal(["data", "other"], Directory.EnumerateDirectories(temp.Root).Select(Path.GetFileName).Order());
        Assert.NotNull((await Start(Other)).Events.Find(previousEvent.Id));
    }

    [Fact]
    public async Task Import_is_refused_while_a_store_uses_the_folder()
    {
        var (store, ev) = await Filled(temp.Data);
        var before = temp.Files("data");
        using var zip = Zip(("settings.json", "{}"));

        await Assert.ThrowsAsync<DataFolderInUseException>(() => time.Complete(DataStore.ImportAsync(zip, temp.Data, time)));

        Assert.Equal(before, temp.Files("data"));
        await store.Events.SaveAsync(ev);
    }
}
