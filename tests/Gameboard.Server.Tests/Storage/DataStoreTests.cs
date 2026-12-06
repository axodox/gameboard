using System.Text.Json;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Storage;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Storage;

public sealed class DataStoreTests : IDisposable
{
    private readonly TempFolder temp = new();
    private readonly FakeTimeProvider time = new();
    private readonly TestLogger logger = new();
    private DataStore? running;

    public void Dispose()
    {
        running?.Dispose();
        temp.Dispose();
    }

    /// <summary>A store loaded from the test's data folder, as after a (re)start: the previous one is stopped.</summary>
    private async Task<DataStore> Start()
    {
        running?.Dispose();
        running = new DataStore(temp.Data, time, logger);
        await running.LoadAsync();
        return running;
    }

    private static string Json<T>(T value) => JsonSerializer.Serialize(value, DomainJson.Options);

    [Fact]
    public void The_default_data_folder_is_in_the_local_app_data()
    {
        Assert.EndsWith(Path.Combine("Gameboard", "data"), DataStore.DefaultFolder);
        Assert.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), DataStore.DefaultFolder);
    }

    [Fact]
    public async Task The_first_start_creates_the_folders_and_the_default_settings()
    {
        var store = await Start();

        Assert.Equal(temp.Data, store.Folder);
        Assert.Equal(new AppSettings(), store.Settings);
        Assert.Equal((7100, null, Language.En), (store.Settings.Port, store.Settings.AdminPinHash, store.Settings.DefaultLanguage));
        Assert.Equal(["settings.json"], temp.Files("data"));
        Assert.True(Directory.Exists(temp.PathOf("data/games")) && Directory.Exists(temp.PathOf("data/templates")) && Directory.Exists(temp.PathOf("data/events")));
        Assert.Empty(store.Games.All);
    }

    [Fact]
    public async Task Settings_survive_a_restart()
    {
        var store = await Start();
        var changed = store.Settings with { Port = 8443, AdminPinHash = "admin-hash", DefaultLanguage = Language.Hu };
        await store.UpdateSettingsAsync(_ => changed);
        Assert.Same(changed, store.Settings);

        Assert.Equal(changed, (await Start()).Settings);
        Assert.Contains("\"defaultLanguage\": \"hu\"", File.ReadAllText(temp.PathOf("data/settings.json")));
    }

    [Fact]
    public async Task A_full_event_with_its_game_and_template_survives_a_restart()
    {
        var store = await Start();
        var game = Sample.Game();
        var template = Sample.Template(game);
        var ev = Sample.PlayedEvent(game);
        await store.Games.SaveAsync(game);
        await store.Templates.SaveAsync(template);
        await store.Events.SaveAsync(ev);
        Assert.Same(ev, store.Events.Find(ev.Id));

        var restarted = await Start();

        var loaded = restarted.Events.Find(ev.Id)!;
        Assert.Equal(Json(ev), Json(loaded));
        Assert.Equal(Json(game), Json(restarted.Games.Find(game.Id)));
        Assert.Equal(Json(template), Json(restarted.Templates.Find(template.Id)));

        // The stored facts the derived state is computed from
        var match = loaded.Matches.First();
        Assert.Equal(4, match.State.Log.Count);
        Assert.Single(match.State.Log, e => e.RemovedAt is not null);
        Assert.Single(match.State.Log, e => e.Claim == ClaimStatus.Approved);
        Assert.Single(match.State.Extensions);
        Assert.Single(match.State.Pauses);
        Assert.Single(match.State.Stops);
        Assert.Equal(3, match.State.Adjustments.Single().Value.Single().Value);
        Assert.Equal(2, match.State.Roles.Count);
        Assert.True(match.State.Rotations > 0);
        Assert.Equal(EventPhase.Break, loaded.Phase(Sample.T0.AddMinutes(16)));
        Assert.Equal(ev.Phase(Sample.T0.AddMinutes(16)), loaded.Phase(Sample.T0.AddMinutes(16)));
        Assert.Equal(("orange-hash", "referee-hash", "anna.jpg"), (loaded.Teams[0].PinHash, loaded.RefereePinHash, loaded.Teams[0].Members[0].Picture));
        Assert.Contains("\"kind\": \"break\"", File.ReadAllText(temp.PathOf($"data/events/{ev.Id}.json")));
    }

    /// <summary>Computed state is not stored: the files would grow, and editing a copy of a fact would have no effect.</summary>
    [Fact]
    public async Task Files_hold_only_the_stored_facts_as_readable_text()
    {
        var store = await Start();
        var game = Sample.Game();
        game.Description = "Race to the summit – őrült ütős játék";
        var ev = Sample.PlayedEvent(game);
        ev.Teams[1].Members[0].Name = "Gergő";
        await store.Games.SaveAsync(game);
        await store.Templates.SaveAsync(Sample.Template(game));
        await store.Events.SaveAsync(ev);

        var files = temp.Files("data").Where(file => file.EndsWith(".json")).Select(file => File.ReadAllText(temp.PathOf($"data/{file}"))).ToList();
        Assert.Equal(4, files.Count);
        string[] computed = ["activeTeams", "matches", "activeMembers", "activeRules", "isStarted", "isComplete", "isRunning", "currentItem", "endsAt", "isHotSeat"];
        Assert.All(files, json => Assert.All(computed, key => Assert.DoesNotContain($"\"{key}\"", json)));
        var stored = File.ReadAllText(temp.PathOf($"data/events/{ev.Id}.json"));
        Assert.Contains("\"name\": \"Gergő\"", stored);
        Assert.Contains("őrült ütős játék", stored);
        Assert.Contains("\"agenda\"", stored);
    }

    [Fact]
    public async Task Removed_games_templates_and_rules_stay_removed_and_restorable()
    {
        var store = await Start();
        var game = Sample.Game();
        game.IsActive = false;
        var template = Sample.Template(game);
        template.IsActive = false;
        await store.Games.SaveAsync(game);
        await store.Templates.SaveAsync(template);

        var restarted = await Start();
        var loaded = restarted.Games.Find(game.Id)!;
        Assert.False(loaded.IsActive);
        Assert.False(loaded.Rules.Single(r => r.Name == "Old rule").IsActive);
        Assert.False(restarted.Templates.Find(template.Id)!.IsActive);
        Assert.Single(restarted.Games.All);

        loaded.IsActive = true;
        await restarted.Games.SaveAsync(loaded);
        Assert.True((await Start()).Games.Find(game.Id)!.IsActive);
    }

    [Fact]
    public async Task Started_events_keep_their_copy_when_the_template_changes()
    {
        var store = await Start();
        var template = Sample.Template(Sample.Game());
        await store.Templates.SaveAsync(template);
        var ev = template.StartEvent(Sample.T0.AddHours(-1), Sample.T0);
        await store.Events.SaveAsync(ev);

        template.Agenda[0].Game!.Name = "Kart race";
        template.Agenda[0].Game!.Rules[0].Points = 999;
        template.Agenda.RemoveAt(2);
        await store.Templates.SaveAsync(template);

        var loaded = (await Start()).Events.Find(ev.Id)!;
        Assert.Equal(3, loaded.Agenda.Count);
        Assert.Equal("Platformer race", loaded.Matches.First().Game.Name);
        Assert.Equal(200, loaded.Matches.First().Game.Rules[0].Points);
    }

    [Fact]
    public async Task Unknown_documents_are_not_found()
    {
        var store = await Start();
        Assert.Null(store.Games.Find(Guid.NewGuid()));
    }

    [Fact]
    public async Task Interrupted_writes_are_recovered_on_start()
    {
        var game = Sample.Game();
        var id = game.Id;
        temp.Write($"data/games/{id}.old.json", Json(game));
        game.Name = "Renamed";
        temp.Write($"data/games/{id}.new.json", Json(game));
        temp.Write("data/settings.new.json", "{ \"port\": 80");
        var (photo, partialPhoto) = ($"photos/{Guid.NewGuid()}/{Guid.NewGuid()}", $"photos/{Guid.NewGuid()}/{Guid.NewGuid()}");
        temp.Write($"data/{photo}.old.jpg", "jpeg");
        temp.Write($"data/{partialPhoto}.new.jpg", "partial jpeg");
        // Not part of the data, so not temporary files of it either
        temp.Write("data/notes.old.txt", "notes");
        temp.Write("data/games/backup.new.json", "backup");

        var store = await Start();

        Assert.Equal("Renamed", store.Games.Find(id)!.Name);
        Assert.Equal(AppSettings.DefaultPort, store.Settings.Port);
        Assert.Equal(new[] { "games/backup.new.json", $"games/{id}.json", "notes.old.txt", $"{photo}.jpg", "settings.json" }.Order(StringComparer.Ordinal), temp.Files("data"));
        Assert.Contains(logger.Messages, message => message.StartsWith($"Deleting {temp.PathOf("data/settings.new.json")}"));
    }

    [Fact]
    public async Task An_interrupted_import_is_finished_on_start()
    {
        var game = Sample.Game();
        temp.Write("data.import-old/settings.json", "{}");
        temp.Write("data.import-new/settings.json", "{ \"port\": 8443 }");
        temp.Write($"data.import-new/games/{game.Id}.json", Json(game));

        var store = await Start();

        Assert.Equal(8443, store.Settings.Port);
        Assert.NotNull(store.Games.Find(game.Id));
        Assert.Equal(["data"], Directory.EnumerateDirectories(temp.Root).Select(Path.GetFileName));
    }

    [Fact]
    public async Task Files_put_there_by_hand_are_ignored()
    {
        temp.Write("data/games/readme.json", "not a game");
        temp.Write("data/games/notes.txt", "notes");

        var store = await Start();

        Assert.Empty(store.Games.All);
    }

    public static TheoryData<string, string> DamagedFiles() => new()
    {
        { "games/2b3c4d5e-0000-0000-0000-000000000001.json", "{ \"name\": \"Platformer" },
        { "templates/2b3c4d5e-0000-0000-0000-000000000002.json", "null" },
        { "events/2b3c4d5e-0000-0000-0000-000000000003.json", "{ \"id\": \"2b3c4d5e-0000-0000-0000-000000000009\" }" },
        { "events/2b3c4d5e-0000-0000-0000-000000000004.json", "{ \"id\": \"2b3c4d5e-0000-0000-0000-000000000004\", \"agenda\": [ { \"id\": \"2b3c4d5e-0000-0000-0000-000000000005\" } ] }" },
        { "events/2b3c4d5e-0000-0000-0000-000000000006.json", "{ \"id\": \"2b3c4d5e-0000-0000-0000-000000000006\", \"agenda\": [ { \"kind\": \"quiz\" } ] }" },
        { "games/2b3c4d5e-0000-0000-0000-000000000007.json", "{ \"id\": \"2b3c4d5e-0000-0000-0000-000000000007\", \"rules\": null }" },
        { "settings.json", "{ \"defaultLanguage\": \"klingon\" }" }
    };

    [Theory]
    [MemberData(nameof(DamagedFiles))]
    public async Task A_damaged_file_stops_the_start_with_its_name(string file, string content)
    {
        temp.Write($"data/{file}", content);

        var error = await Assert.ThrowsAsync<InvalidDataException>(Start);

        Assert.Contains(Path.GetFileName(file), error.Message);
        Assert.Equal(content, File.ReadAllText(temp.PathOf($"data/{file}")));
    }

    [Fact]
    public async Task Photos_are_saved_read_and_deleted()
    {
        var store = await Start();
        var (ev, anna, bence) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        await store.Photos.SaveAsync(ev, anna, [1, 2, 3]);
        await store.Photos.SaveAsync(ev, bence, [4, 5]);
        await store.Photos.SaveAsync(ev, anna, [6]);

        Assert.Equal([6], await store.Photos.ReadAsync(ev, anna));
        Assert.Equal(new[] { $"photos/{ev}/{anna}.jpg", $"photos/{ev}/{bence}.jpg" }.Order(StringComparer.Ordinal).Append("settings.json"), temp.Files("data"));

        await store.Photos.DeleteAsync(ev, anna);
        Assert.Null(await store.Photos.ReadAsync(ev, anna));

        await store.Photos.DeleteEventAsync(ev);
        await store.Photos.DeleteEventAsync(ev);
        Assert.Null(await store.Photos.ReadAsync(ev, bence));
        Assert.Equal(["settings.json"], temp.Files("data"));
    }

    [Fact]
    public async Task Photos_of_an_archived_event_are_deleted_on_start_if_archiving_stopped_half_way()
    {
        var store = await Start();
        var archived = Sample.PlayedEvent();
        var other = Sample.PlayedEvent();
        var (anna, gergo) = (archived.Teams[0].Members[0].Id, other.Teams[1].Members[0].Id);
        await store.Photos.SaveAsync(archived.Id, anna, [1]);
        await store.Photos.SaveAsync(other.Id, gergo, [2]);
        archived.RemoveItem(archived.Matches.Last().Id);
        archived.Finish(Sample.T0.AddHours(1));
        archived.Archive(Sample.T0.AddHours(2));
        await store.Events.SaveAsync(archived);
        await store.Events.SaveAsync(other);

        var restarted = await Start();

        Assert.Null(await restarted.Photos.ReadAsync(archived.Id, anna));
        Assert.Equal([2], await restarted.Photos.ReadAsync(other.Id, gergo));
    }

    [Fact]
    public async Task A_second_store_cannot_use_a_folder_in_use()
    {
        var first = await Start();
        await first.Games.SaveAsync(Sample.Game());

        var second = new DataStore(temp.Data, time);
        var error = await Assert.ThrowsAsync<DataFolderInUseException>(() => time.Complete(second.LoadAsync()));

        Assert.Contains(temp.Data, error.Message);
        await first.Games.SaveAsync(Sample.Game());
        Assert.Equal(2, first.Games.All.Count);

        // Once the first one stops, the folder is free
        first.Dispose();
        await second.LoadAsync();
        Assert.Equal(2, second.Games.All.Count);
        second.Dispose();
    }

    [Fact]
    public async Task A_start_which_fails_leaves_the_folder_free()
    {
        var damaged = temp.Write($"data/games/{Guid.NewGuid()}.json", "{ broken");
        await Assert.ThrowsAsync<InvalidDataException>(Start);

        // Someone moves the damaged file away and starts again
        File.Delete(damaged);
        Assert.Empty((await Start()).Games.All);
    }

    [Fact]
    public void A_store_which_was_never_loaded_can_be_disposed()
    {
        using var store = new DataStore(temp.Data, time);
        Assert.False(Directory.Exists(temp.Data));
    }
}
