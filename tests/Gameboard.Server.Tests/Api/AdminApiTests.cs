using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Templates;
using Gameboard.Server.Api;
using Gameboard.Server.Live;
using Gameboard.Server.Security;

namespace Gameboard.Server.Tests.Api;

/// <summary>The games and events page: the library, starting events, and managing started events.</summary>
public sealed class AdminApiTests : IAsyncLifetime
{
    private readonly TempFolder temp = new();
    private GameboardServer server = null!;
    private HttpClient admin = null!;

    public async Task InitializeAsync()
    {
        server = new GameboardServer(temp);
        admin = server.Client(await server.AdminTokenAsync());
    }

    public async Task DisposeAsync()
    {
        await server.DisposeAsync();
        temp.Dispose();
    }

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<T>(DomainJson.Options))!;

    private Task<HttpResponseMessage> PutAsync<T>(string url, T body) => admin.PutAsJsonAsync(url, body, DomainJson.Options);

    [Fact]
    public async Task Games_are_saved_whole_and_removed_and_restored()
    {
        var game = Sample.Game();
        var anonymous = server.Client();
        await anonymous.PutAsJsonAsync($"/api/admin/games/{game.Id}", game, DomainJson.Options).ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Required);

        // Created with the id of the address, saved twice without harm
        var saved = await ReadAsync<Game>(await PutAsync($"/api/admin/games/{game.Id}", game).OkAsync());
        await PutAsync($"/api/admin/games/{game.Id}", game).OkAsync();
        Assert.Equal((game.Id, true, 7), (saved.Id, saved.IsActive, saved.Rules.Count));
        var listed = await anonymous.GetFromJsonAsync<List<Game>>("/api/admin/games", DomainJson.Options);
        Assert.Equal(game.Id, Assert.Single(listed!).Id);

        // Invalid settings, deleted rules
        var invalid = game.Clone();
        invalid.MatchLength = TimeSpan.Zero;
        await PutAsync($"/api/admin/games/{game.Id}", invalid).ProblemAsync(HttpStatusCode.BadRequest, "game.matchLength");
        var fewer = game.Clone();
        fewer.Rules.RemoveAt(0);
        await PutAsync($"/api/admin/games/{game.Id}", fewer).ProblemAsync(HttpStatusCode.BadRequest, "rule.deleted");
        await admin.PutAsync($"/api/admin/games/{game.Id}", new StringContent("""{"name":"No rules","rules":null}""", Encoding.UTF8, "application/json"))
            .ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");

        // Remove and restore; editing a removed game keeps it removed
        await admin.DeleteAsync($"/api/admin/games/{game.Id}").OkAsync();
        Assert.False(server.Store.Games.Find(game.Id)!.IsActive);
        var renamed = game.Clone();
        renamed.Name = "Platformer race 2";
        Assert.False((await ReadAsync<Game>(await PutAsync($"/api/admin/games/{game.Id}", renamed).OkAsync())).IsActive);
        await admin.PostAsync($"/api/admin/games/{game.Id}/restore", null).OkAsync();
        var restored = await anonymous.GetFromJsonAsync<Game>($"/api/admin/games/{game.Id}", DomainJson.Options);
        Assert.Equal((true, "Platformer race 2"), (restored!.IsActive, restored.Name));

        await anonymous.GetAsync($"/api/admin/games/{Guid.NewGuid()}").ProblemAsync(HttpStatusCode.NotFound, "game.notFound");
        await admin.DeleteAsync($"/api/admin/games/{Guid.NewGuid()}").ProblemAsync(HttpStatusCode.NotFound, "game.notFound");
        await admin.PostAsync($"/api/admin/games/{Guid.NewGuid()}/restore", null).ProblemAsync(HttpStatusCode.NotFound, "game.notFound");
    }

    [Fact]
    public async Task Templates_are_saved_removed_restored_and_started()
    {
        var template = Sample.Template(Sample.Game());
        await PutAsync($"/api/admin/templates/{template.Id}", template).OkAsync();
        var empty = Sample.Template(Sample.Game());
        empty.Agenda.Clear();
        await PutAsync($"/api/admin/templates/{empty.Id}", empty).ProblemAsync(HttpStatusCode.BadRequest, "template.noMatch");
        var crowded = Sample.Template(Sample.Game());
        crowded.MaxTeams = 5; // the scoreboard shows two teams
        await PutAsync($"/api/admin/templates/{crowded.Id}", crowded).ProblemAsync(HttpStatusCode.BadRequest, "template.maxTeams");
        Assert.Single((await server.Client().GetFromJsonAsync<List<EventTemplate>>("/api/admin/templates", DomainJson.Options))!);
        Assert.Equal(template.Name, (await server.Client().GetFromJsonAsync<EventTemplate>($"/api/admin/templates/{template.Id}", DomainJson.Options))!.Name);
        await server.Client().GetAsync($"/api/admin/templates/{Guid.NewGuid()}").ProblemAsync(HttpStatusCode.NotFound, "template.notFound");

        // Started twice with the same id: one event, planned for today at the template's time
        server.Time.SetLocalTimeZone(TimeZoneInfo.CreateCustomTimeZone("CET", TimeSpan.FromHours(1), "CET", "CET"));
        var eventId = Guid.NewGuid();
        var start = await admin.PostAsJsonAsync($"/api/admin/templates/{template.Id}/start", new { eventId }).OkAsync();
        Assert.Equal(HttpStatusCode.Created, start.StatusCode);
        var summary = await ReadAsync<EventSummary>(start);
        Assert.Equal((eventId, template.Id, EventPhase.BeforeEvent, Sample.T0, 2, 0), (summary.Id, summary.TemplateId, summary.Phase, summary.PlannedStart, summary.MatchCount, summary.MatchesPlayed));
        await admin.PostAsJsonAsync($"/api/admin/templates/{template.Id}/start", new { eventId }).OkAsync();
        Assert.Single(server.Store.Events.All);

        // The event keeps its copy when the template changes
        template.Name = "Changed";
        await PutAsync($"/api/admin/templates/{template.Id}", template).OkAsync();
        Assert.Equal("Friday team building", server.Store.Events.Find(eventId)!.Name);

        // An id of another template's event, removed templates
        var other = Sample.Template(Sample.Game());
        await PutAsync($"/api/admin/templates/{other.Id}", other).OkAsync();
        await admin.PostAsJsonAsync($"/api/admin/templates/{other.Id}/start", new { eventId }).ProblemAsync(HttpStatusCode.BadRequest, "event.idTaken");
        await admin.DeleteAsync($"/api/admin/templates/{other.Id}").OkAsync();
        await admin.PostAsJsonAsync($"/api/admin/templates/{other.Id}/start", new { eventId = Guid.NewGuid() }).ProblemAsync(HttpStatusCode.NotFound, "template.notFound");
        await admin.PostAsJsonAsync($"/api/admin/templates/{Guid.NewGuid()}/start", new { eventId = Guid.NewGuid() }).ProblemAsync(HttpStatusCode.NotFound, "template.notFound");
        await admin.PostAsync($"/api/admin/templates/{other.Id}/restore", null).OkAsync();
        Assert.True(server.Store.Templates.Find(other.Id)!.IsActive);
    }

    /// <summary>A save made on version <paramref name="basedOn"/> (<c>If-Match</c>), none to save over any version.</summary>
    private Task<HttpResponseMessage> SaveAsync<T>(string url, T body, string? basedOn)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, url) { Content = JsonContent.Create(body, options: DomainJson.Options) };
        if (basedOn is not null) request.Headers.TryAddWithoutValidation("If-Match", basedOn);
        return admin.SendAsync(request);
    }

    private static string Tag(HttpResponseMessage response) => response.Headers.ETag!.ToString();

    [Fact]
    public async Task A_game_saved_over_a_version_another_window_saved_is_refused()
    {
        var game = Sample.Game();
        var url = $"/api/admin/games/{game.Id}";
        var created = Tag(await SaveAsync(url, game, null).OkAsync());
        var read = await server.Client().GetAsync(url).OkAsync();
        Assert.Equal(created, Tag(read));

        // Window A renames it; window B, which read the same version, saves its description over it
        var renamed = game.Clone();
        renamed.Name = "Platformer race (A)";
        var afterA = Tag(await SaveAsync(url, renamed, created).OkAsync());
        Assert.NotEqual(created, afterA);
        var described = game.Clone();
        described.Description = "Edited in B";
        await SaveAsync(url, described, created).ProblemAsync(HttpStatusCode.Conflict, "game.changed");
        Assert.Equal("Platformer race (A)", server.Store.Games.Find(game.Id)!.Name);

        // A's save sent again (its answer was lost) finds its own version; B saving over it on purpose sends no tag
        Assert.Equal(afterA, Tag(await SaveAsync(url, renamed, created).OkAsync()));
        var overwritten = Tag(await SaveAsync(url, described, null).OkAsync());
        Assert.Equal("Edited in B", server.Store.Games.Find(game.Id)!.Description);

        // Removing and restoring it in the list is no edit: the editor's version still counts
        await admin.DeleteAsync(url).OkAsync();
        Assert.Equal(overwritten, Tag(await server.Client().GetAsync(url).OkAsync()));
        described.Name = "Platformer";
        await SaveAsync(url, described, overwritten).OkAsync();
    }

    [Fact]
    public async Task A_template_saved_over_a_version_another_window_saved_is_refused()
    {
        var template = Sample.Template(Sample.Game());
        var url = $"/api/admin/templates/{template.Id}";
        var created = Tag(await SaveAsync(url, template, null).OkAsync());
        Assert.Equal(created, Tag(await server.Client().GetAsync(url).OkAsync()));
        template.Name = "Friday team building (A)";
        var afterA = Tag(await SaveAsync(url, template, created).OkAsync());
        template.Name = "Friday team building";
        template.Description = "Edited in B";
        await SaveAsync(url, template, created).ProblemAsync(HttpStatusCode.Conflict, "template.changed");
        await SaveAsync(url, template, afterA).OkAsync();
        Assert.Equal(("Friday team building", "Edited in B"), (server.Store.Templates.Find(template.Id)!.Name, server.Store.Templates.Find(template.Id)!.Description));
    }

    [Fact]
    public async Task Event_details_change_only_what_is_sent()
    {
        var ev = await server.AddEventAsync();
        var url = $"/api/admin/events/{ev.Id}/details";
        await admin.PutAsJsonAsync(url, new { name = "Winter games" }).OkAsync();
        await admin.PutAsJsonAsync(url, new { description = " Snacks at six " }).OkAsync();
        var stored = server.Store.Events.Find(ev.Id)!;
        Assert.Equal(("Winter games", "Snacks at six", ev.PlannedStart), (stored.Name, stored.Description, stored.PlannedStart));
        await admin.PutAsJsonAsync(url, new { plannedStart = Sample.T0.AddHours(2) }).OkAsync();
        stored = server.Store.Events.Find(ev.Id)!;
        Assert.Equal(("Winter games", "Snacks at six", Sample.T0.AddHours(2)), (stored.Name, stored.Description, stored.PlannedStart));
        await admin.PutAsJsonAsync(url, new { name = " " }).ProblemAsync(HttpStatusCode.BadRequest, "event.nameRequired");
    }

    [Fact]
    public async Task Events_are_listed_managed_removed_restored_and_archived()
    {
        var ev = await server.AddEventAsync();
        var orange = ev.Teams[0];
        var photo = Guid.NewGuid();
        await server.Store.Photos.SaveAsync(ev.Id, photo, [0xFF, 0xD8, 0xFF, 0xE0]);
        await server.UpdateEventAsync(ev.Id, e =>
        {
            e.UpdateMember(orange.Id, orange.Members[0].Id, "Anna", $"{photo}.jpg", true);
            return true;
        });
        await using var screen = await LiveClient.JoinAsync(server, ev.Id, ViewRole.Screen);

        var events = await server.Client().GetFromJsonAsync<List<EventSummary>>("/api/admin/events", DomainJson.Options);
        Assert.Equal((ev.Id, true, 2), (events![0].Id, events[0].IsActive, events[0].Teams.Count));
        await server.Client().GetAsync($"/api/admin/events/{ev.Id}").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Required);
        var manage = await admin.GetFromJsonAsync<EventView>($"/api/admin/events/{ev.Id}", DomainJson.Options);
        Assert.Equal(ViewRole.Admin, manage!.Role);
        Assert.Equal(7, manage.Agenda[0].Source!.Rules.Count); // the full copy, switched off rules too
        Assert.Null(manage.Agenda[1].Source);

        // The details, and the agenda like the referee's
        await admin.PutAsJsonAsync($"/api/admin/events/{ev.Id}/details", new { name = "Winter games", description = "", plannedStart = Sample.T0.AddHours(1) }).OkAsync();
        await admin.PostAsJsonAsync($"/api/admin/events/{ev.Id}/agenda", new { changes = new[] { new { op = "addBreak", itemId = Guid.NewGuid(), seconds = 300 } } }).OkAsync();
        var changed = await screen.WaitForAsync(v => v.Agenda.Count == 4);
        Assert.Equal(("Winter games", Sample.T0.AddHours(1)), (changed.Name, changed.PlannedStart));
        Assert.Equal("/api/events/" + ev.Id + "/photos/" + photo + ".jpg", changed.Teams[0].Members[0].Photo);

        // Remove and restore: the screens following it are told. A retry of the removal (its answer was lost) gets the same answer.
        var removal = Guid.NewGuid().ToString();
        for (var i = 0; i < 2; i++)
        {
            using var remove = new HttpRequestMessage(HttpMethod.Delete, $"/api/admin/events/{ev.Id}");
            remove.Headers.Add(EventCommands.RequestIdHeader, removal);
            Assert.Equal(HttpStatusCode.NoContent, (await admin.SendAsync(remove)).StatusCode);
        }
        Assert.Equal("event.notFound", await screen.WaitForEndAsync());
        Assert.False((await server.Client().GetFromJsonAsync<List<EventSummary>>("/api/admin/events", DomainJson.Options))![0].IsActive);
        await server.Client().GetAsync($"/api/events/{ev.Id}").ProblemAsync(HttpStatusCode.NotFound, "event.notFound");
        await admin.PostAsync($"/api/admin/events/{ev.Id}/restore", null).OkAsync();
        await admin.PostAsync($"/api/admin/events/{Guid.NewGuid()}/restore", null).ProblemAsync(HttpStatusCode.NotFound, "event.notFound");
        Assert.Equal("Winter games", (await server.Client().GetFromJsonAsync<EventView>($"/api/events/{ev.Id}", DomainJson.Options))!.Name);

        // Archive: the photos are deleted, the rest is kept
        await admin.PostAsync($"/api/admin/events/{ev.Id}/archive", null).OkAsync();
        Assert.Empty(temp.Files($"data/photos/{ev.Id}"));
        var archived = (await server.Client().GetFromJsonAsync<EventView>($"/api/events/{ev.Id}", DomainJson.Options))!;
        Assert.Equal((Sample.T0, (string?)null, "Anna"), (archived.ArchivedAt, archived.Teams[0].Members[0].Photo, archived.Teams[0].Members[0].Name));
        await admin.PostAsync($"/api/admin/events/{ev.Id}/archive", null).ProblemAsync(HttpStatusCode.BadRequest, "event.archived");
        await server.Client().GetAsync($"/api/events/{ev.Id}/photos/{photo}.jpg").ProblemAsync(HttpStatusCode.NotFound, "photo.notFound");
    }

    [Fact]
    public async Task Event_cards_say_how_far_the_event_is()
    {
        async Task<EventSummary> CardAsync(Guid id) =>
            (await server.Client().GetFromJsonAsync<List<EventSummary>>("/api/admin/events", DomainJson.Options))!.Single(e => e.Id == id);

        // Before the first match: nothing started, no match is current
        var fresh = await server.AddEventAsync();
        var card = await CardAsync(fresh.Id);
        Assert.Equal(((DateTimeOffset?)null, (int?)null, 2, 0), (card.StartedAt, card.CurrentMatch, card.AgendaMatches, card.PhotoCount));

        // A match runs: it is the current one
        await server.UpdateEventAsync(fresh.Id, e =>
        {
            e.Teams.ForEach(t => e.ApproveTeam(t.Id, true));
            e.StartMatch(Sample.T0);
            return e;
        });
        card = await CardAsync(fresh.Id);
        Assert.Equal((Sample.T0, 1), (card.StartedAt, card.CurrentMatch));

        // In the break after the first match the next one is; photos of removed teams count too (archiving deletes them)
        var played = Sample.PlayedEvent();
        played.Teams[1].Members[0].Picture = "gergo.jpg";
        played.Teams[1].IsActive = false;
        await server.Store.Events.SaveAsync(played);
        card = await CardAsync(played.Id);
        Assert.Equal((Sample.T0, 2, 2, 2), (card.StartedAt, card.CurrentMatch, card.AgendaMatches, card.PhotoCount));
    }

    [Fact]
    public async Task A_running_event_is_not_removed()
    {
        var ev = await server.AddEventAsync();
        await server.UpdateEventAsync(ev.Id, e =>
        {
            e.Teams.ForEach(t => e.ApproveTeam(t.Id, true));
            e.StartMatch(Sample.T0);
            return e;
        });

        await admin.DeleteAsync($"/api/admin/events/{ev.Id}").ProblemAsync(HttpStatusCode.BadRequest, "event.running");
        await admin.PutAsJsonAsync($"/api/admin/events/{ev.Id}/details", new { name = "x", description = "", plannedStart = Sample.T0.AddHours(1) })
            .ProblemAsync(HttpStatusCode.BadRequest, "event.started");
        var summary = (await server.Client().GetFromJsonAsync<JsonElement>("/api/admin/events"))[0];
        Assert.Equal("matchRunning", summary.GetProperty("phase").GetString());
    }
}
