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

    public void Dispose() => temp.Dispose();

    /// <summary>A store loaded from the test's data folder, as after a (re)start.</summary>
    private async Task<DataStore> Start()
    {
        var store = new DataStore(temp.Data, time);
        await store.LoadAsync();
        return store;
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
        await store.SaveSettingsAsync(changed);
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

        var store = await Start();

        Assert.Equal("Renamed", store.Games.Find(id)!.Name);
        Assert.Equal(AppSettings.DefaultPort, store.Settings.Port);
        Assert.Equal([$"games/{id}.json", "settings.json"], temp.Files("data"));
    }

    [Fact]
    public async Task An_interrupted_import_is_finished_on_start()
    {
        var game = Sample.Game();
        temp.Write("data.old/settings.json", "{}");
        temp.Write("data.new/settings.json", "{ \"port\": 8443 }");
        temp.Write($"data.new/games/{game.Id}.json", Json(game));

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
}
