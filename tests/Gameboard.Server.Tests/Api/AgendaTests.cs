using System.Net;
using System.Net.Http.Json;
using Gameboard.Domain;
using Gameboard.Domain.Logic;
using Gameboard.Server.Live;

namespace Gameboard.Server.Tests.Api;

/// <summary>The referee's agenda draft: saved at once, every step or none.</summary>
public sealed class AgendaTests : EventTest
{
    private Task<HttpResponseMessage> SaveAsync(params object[] changes) => Referee.PostAsJsonAsync($"{RefereeUrl}/agenda", new { changes });

    /// <summary>The matches counted and played on the event's card of the games and events page.</summary>
    private async Task<(int Count, int Played)> PlayedAsync()
    {
        var summary = (await Server.Client().GetFromJsonAsync<List<EventSummary>>("/api/admin/events", DomainJson.Options))!.Single();
        return (summary.MatchCount, summary.MatchesPlayed);
    }

    [Fact]
    public async Task Upcoming_items_are_moved_removed_changed_and_added()
    {
        var library = Sample.Game();
        library.Name = "Kart race";
        library.MatchLength = TimeSpan.FromMinutes(10);
        await Server.Client(await Server.AdminTokenAsync()).PutAsJsonAsync($"/api/admin/games/{library.Id}", library, DomainJson.Options).OkAsync();
        var (match1, pause, match2) = (Event.Agenda[0].Id, Event.Agenda[1].Id, Event.Agenda[2].Id);
        var (kart, extra) = (Guid.NewGuid(), Guid.NewGuid());

        await SaveAsync(
            new { op = "addMatch", itemId = kart, gameId = library.Id },
            new { op = "addBreak", itemId = extra, seconds = 900 },
            new { op = "move", itemId = kart, index = 1 },
            new { op = "breakDuration", itemId = pause, seconds = 300 },
            new { op = "remove", itemId = extra }).OkAsync();

        var view = await Screen.WaitForAsync(v => v.Agenda.Count == 4);
        Assert.Equal([match1, kart, pause, match2], view.Agenda.Select(i => i.Id));
        Assert.Equal(("Kart race", 2), (view.Agenda[1].Game!.Name, view.Agenda[1].Number));
        Assert.Equal(300, view.Agenda[2].BreakSeconds);
        // 17:30 match (25), 17:55 kart (10), 18:05 break (5), 18:10 match
        Assert.Equal(Sample.T0.AddMinutes(40), view.Agenda[3].Start);
        Assert.Equal(Sample.T0.AddMinutes(65), view.EstimatedEnd);
    }

    [Fact]
    public async Task A_draft_with_a_rejected_step_changes_nothing()
    {
        var before = Server.Store.Events.Find(EventId)!.Agenda.Select(i => i.Id).ToList();
        var pause = Event.Agenda[1].Id;

        await SaveAsync(new { op = "remove", itemId = pause }, new { op = "remove", itemId = Guid.NewGuid() }).ProblemAsync(HttpStatusCode.NotFound, "agenda.notFound");
        await SaveAsync(new { op = "addMatch", itemId = Guid.NewGuid(), gameId = Guid.NewGuid() }).ProblemAsync(HttpStatusCode.NotFound, "game.notFound");
        await SaveAsync(new { op = "breakDuration", itemId = Event.Agenda[0].Id, seconds = 60 }).ProblemAsync(HttpStatusCode.BadRequest, "agenda.notBreak");
        await SaveAsync(new { op = "move", itemId = pause, index = 9 }).ProblemAsync(HttpStatusCode.BadRequest, "agenda.moveInvalid");

        // Steps missing what they need, or which are not known
        foreach (var op in new[] { "move", "breakDuration", "addMatch", "addBreak", "replay", "game" })
            await SaveAsync(new { op, itemId = pause }).ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");
        await SaveAsync(new { op = 42, itemId = pause }).ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");
        await SaveAsync(new { op = "teleport", itemId = pause }).ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");
        await SaveAsync(new { itemId = pause }).ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");

        Assert.Equal(before, Server.Store.Events.Find(EventId)!.Agenda.Select(i => i.Id));
    }

    [Fact]
    public async Task Played_matches_are_excluded_restored_and_replayed()
    {
        await StartMatchAsync();
        await ScoreAsync(Orange, TeamUrl, Rule("Coins collected").Id).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { }).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { }).OkAsync();
        var first = Event.Agenda[0].Id;
        await SaveAsync(new { op = "replay", itemId = Event.Agenda[2].Id, newItemId = Guid.NewGuid() }).ProblemAsync(HttpStatusCode.BadRequest, "agenda.notPlayed");

        await SaveAsync(new { op = "exclude", itemId = first }).OkAsync();
        var excluded = await Screen.WaitForAsync(v => !v.Agenda[0].IsActive);
        Assert.Equal((ItemStatus.Excluded, 0, 0), (excluded.Agenda[0].Status, excluded.Teams[0].Total, excluded.Teams[0].MatchesWon));
        Assert.Equal((1, 0), await PlayedAsync());

        await SaveAsync(new { op = "include", itemId = first }).OkAsync();
        Assert.Equal(10, (await Screen.WaitForAsync(v => v.Agenda[0].IsActive)).Teams[0].Total);
        Assert.Equal((2, 1), await PlayedAsync());

        var replay = Guid.NewGuid();
        await SaveAsync(new { op = "replay", itemId = first, newItemId = replay }).OkAsync();
        var replayed = await Screen.WaitForAsync(v => v.Agenda.Count == 4);
        Assert.Equal((replay, first, false), (replayed.Agenda[2].Id, replayed.Agenda[2].ReplayOfId, replayed.Agenda[0].IsActive));
    }
}
