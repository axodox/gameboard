using System.Net;
using System.Net.Http.Json;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Logic;
using Gameboard.Server.Api;
using Gameboard.Server.Live;

namespace Gameboard.Server.Tests.Api;

/// <summary>
/// The referee's match control and the time based transitions of the ticker (fake time), seen on the live views.
/// The sample game: 25 minutes, hot seat rounds of 60 seconds, spies; a 10 minute break, then a second match.
/// </summary>
public sealed class MatchFlowTests : EventTest
{
    private static readonly DateTimeOffset T0 = Sample.T0;

    private Guid gergo, hanna, istvan;

    public override async Task InitializeAsync()
    {
        await base.InitializeAsync();
        (gergo, hanna, istvan) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        await Blue.PutAsJsonAsync($"{TeamUrl}/members", new
        {
            members = new[] { new { id = gergo, name = "Gergő" }, new { id = hanna, name = "Hanna" }, new { id = istvan, name = "István" } }
        }).OkAsync();
    }

    private TeamMatchView BlueTeam(EventView view) => view.Match!.Teams.Single(t => t.TeamId == BlueId);

    [Fact]
    public async Task The_first_match_starts_once_two_teams_are_approved()
    {
        await using var referee = await LiveClient.JoinAsync(Server, EventId, ViewRole.Referee, RefereeToken);
        await Referee.PostAsync($"{RefereeUrl}/match/start", null).ProblemAsync(HttpStatusCode.BadRequest, "teams.notApproved");
        await Referee.PutAsJsonAsync($"{RefereeUrl}/teams/{OrangeId}/approval", new { approved = true }).OkAsync();
        await Referee.PutAsJsonAsync($"{RefereeUrl}/teams/{BlueId}/approval", new { approved = true }).OkAsync();
        Assert.Null((await referee.WaitForAsync(v => v.Teams.All(t => t.IsApproved))).Referee!.StartBlockedBy);

        await Referee.PostAsync($"{RefereeUrl}/match/start", null).OkAsync();
        var running = await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchRunning);
        Assert.False(running.RegistrationOpen);
        var match = running.Match!;
        Assert.Equal((1, MatchStatus.Running, T0, 1500d, 1500d, T0.AddMinutes(25)), (match.Number, match.Status, match.StartedAt, match.LengthSeconds, match.TimeLeftSeconds, match.EndsAt));
        Assert.Equal(new RoundView(1, 60, T0.AddMinutes(1)), match.Round);
        Assert.Equal("Platformer race", match.Game.Name);
        Assert.Equal(6, match.Game.Rules.Count); // the switched off rule is left out
        // A streak says when it is earned, the other rules have none
        Assert.Equal(new StreakView(Rule("Enemies defeated").Id, "Enemies defeated", 5, 10), match.Game.Rules.Single(r => r.Type == RuleType.Streak).Streak);
        Assert.All(match.Game.Rules.Where(r => r.Type != RuleType.Streak), r => Assert.Null(r.Streak));
        // The team phones show the rules' descriptions ("Details")
        var teamView = await Blue.GetFromJsonAsync<EventView>($"{TeamUrl}/view", DomainJson.Options);
        Assert.Equal("Gold coins only", teamView!.Match!.Game.Rules.Single(r => r.Id == Rule("Coins collected").Id).Description);
        Assert.Equal([ItemStatus.Running, ItemStatus.Next, ItemStatus.Upcoming], running.Agenda.Select(i => i.Status));

        // Hot seat: István (last) spies while Gergő, then Hanna play
        Assert.Equal(
            [(gergo, CurrentRole.Playing, NextRole.None), (hanna, CurrentRole.None, NextRole.Player), (istvan, CurrentRole.Spying, NextRole.None)],
            BlueTeam(running).Members.Select(m => (m.MemberId, m.Role, m.Next)));
        Assert.Equal(T0.AddMinutes(2), BlueTeam(running).SpySwapAt);

        await Referee.PostAsync($"{RefereeUrl}/match/start", null).ProblemAsync(HttpStatusCode.BadRequest, "match.noneToStart");
        await Referee.PutAsJsonAsync($"{RefereeUrl}/teams/{OrangeId}/approval", new { approved = false }).ProblemAsync(HttpStatusCode.BadRequest, "registration.closed");
    }

    [Fact]
    public async Task Hot_seat_rounds_and_breaks_follow_the_clock()
    {
        await StartMatchAsync();

        Wait(TimeSpan.FromSeconds(61));
        var second = await Screen.WaitForAsync(v => v.Match!.Round!.Number == 2);
        Assert.Equal(new RoundView(2, 60, T0.AddMinutes(2)), second.Match!.Round);
        // "Playing → spy": Hanna spies in the next round
        Assert.Equal((hanna, CurrentRole.Playing, NextRole.Spy), BlueTeam(second).Members.Select(m => (m.MemberId, m.Role, m.Next)).ElementAt(1));

        // A break waits for the end of the round
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/break", new { seconds = 120 }).OkAsync();
        var queued = await Screen.WaitForAsync(v => v.Match!.QueuedPause is not null);
        Assert.Equal(new PauseView(T0.AddMinutes(2), T0.AddMinutes(4), 120), queued.Match!.QueuedPause);
        Assert.Equal(T0.AddMinutes(27), queued.Match.EndsAt);
        Assert.Equal(EventPhase.MatchRunning, queued.Phase);
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/break", new { seconds = 60 }).ProblemAsync(HttpStatusCode.BadRequest, "break.exists");

        // It starts without a new fact: the phase change alone is pushed
        Wait(TimeSpan.FromSeconds(60));
        var paused = await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchPaused);
        Assert.Equal((MatchStatus.Paused, 120d), (paused.Match!.Status, paused.Match.ElapsedSeconds));
        Assert.Null(paused.Match.QueuedPause);
        Assert.NotNull(paused.Match.Pause);
        await ScoreAsync(Orange, Rule("Coins collected").Id).ProblemAsync(HttpStatusCode.BadRequest, "score.locked");

        // +1 min on the running break, then it ends and the clock goes on
        await Referee.PostAsJsonAsync($"{RefereeUrl}/break/adjust", new { seconds = 60 }).OkAsync();
        Assert.Equal(T0.AddMinutes(5), (await Screen.WaitForAsync(v => v.Match!.Pause?.EndAt == T0.AddMinutes(5))).Match!.Pause!.EndAt);
        Wait(TimeSpan.FromMinutes(3));
        var resumed = await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchRunning);
        Assert.Equal((121d, T0.AddMinutes(28)), (resumed.Match!.ElapsedSeconds, resumed.Match.EndsAt));

        // A queued break can be cancelled
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/break", new { seconds = 300 }).OkAsync();
        await Screen.WaitForAsync(v => v.Match!.QueuedPause is not null);
        await Referee.DeleteAsync($"{RefereeUrl}/match/break").OkAsync();
        await Screen.WaitForAsync(v => v.Match!.QueuedPause is null);
        await Referee.DeleteAsync($"{RefereeUrl}/match/break").ProblemAsync(HttpStatusCode.BadRequest, "break.notQueued");
        await Referee.PostAsJsonAsync($"{RefereeUrl}/break/adjust", new { seconds = 60 }).ProblemAsync(HttpStatusCode.BadRequest, "break.notRunning");
    }

    [Fact]
    public async Task Time_changes_move_the_end_and_a_tie_at_time_up_waits_for_the_referee()
    {
        await StartMatchAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/time", new { seconds = 300 }).OkAsync();
        Assert.Equal(T0.AddMinutes(30), (await Screen.WaitForAsync(v => v.Match!.LengthSeconds == 1800)).Match!.EndsAt);
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/time", new { seconds = -630 }).OkAsync();
        await Screen.WaitForAsync(v => v.Match!.LengthSeconds == 1170);

        // The last round is cut short by the end of the match, and so is the last spy turn
        Wait(TimeSpan.FromSeconds(19 * 60 + 1));
        var last = await Screen.WaitForAsync(v => v.Match!.Round!.Number == 20);
        Assert.Equal(T0.AddSeconds(1170), last.Match!.Round!.EndsAt);
        Assert.Null(BlueTeam(last).SpySwapAt);

        // The time runs out with 0 : 0
        Wait(TimeSpan.FromSeconds(29));
        var tie = await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchEnded);
        Assert.Equal((EndReason.TimeUp, T0.AddSeconds(1170), true), (tie.Match!.EndReason, tie.Match.EndedAt, tie.Match.IsTiePending));
        Assert.Null(tie.Match.Round);
        Assert.Null(BlueTeam(tie).SpySwapAt);
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/time", new { seconds = 300 }).ProblemAsync(HttpStatusCode.BadRequest, "match.notRunning");
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/resume", new { }).ProblemAsync(HttpStatusCode.BadRequest, "match.resumeNeedsTime");

        // Overtime: +2 min, still a tie, then the referee abandons it
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/resume", new { addSeconds = 120 }).OkAsync();
        var overtime = await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchRunning);
        Assert.True(overtime.Match!.IsOvertime);
        Wait(TimeSpan.FromMinutes(2));
        await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchEnded);

        await Referee.PostAsync($"{RefereeUrl}/match/abandon", null).OkAsync();
        var abandoned = await Screen.WaitForAsync(v => v.Phase == EventPhase.Break);
        Assert.Equal(MatchStatus.Abandoned, abandoned.Match!.Status);
        Assert.Equal((ItemStatus.Abandoned, true), (abandoned.Agenda[0].Status, abandoned.Agenda[0].Result!.IsAbandoned));
        Assert.Empty(abandoned.Agenda[0].Result!.Winners);
        Assert.Equal(new BreakView(abandoned.Agenda[1].Id, T0.AddSeconds(1290), T0.AddSeconds(1890), 600), abandoned.Break);
        await Referee.PostAsync($"{RefereeUrl}/match/abandon", null).ProblemAsync(HttpStatusCode.BadRequest, "match.notEnded");
    }

    [Fact]
    public async Task Without_hot_seat_spies_swap_on_their_interval()
    {
        var game = Event.Matches.First().Game.Clone();
        game.HotSeatInterval = TimeSpan.Zero;
        game.MatchLength = TimeSpan.FromMinutes(8);
        await Referee.PostAsJsonAsync($"{RefereeUrl}/agenda", new { changes = new object[] { new { op = "game", itemId = Event.Matches.First().Id, game } } }).OkAsync();
        await StartMatchAsync();

        var start = Screen.Latest!;
        Assert.Null(start.Match!.Round);
        Assert.Equal(T0.AddMinutes(3), BlueTeam(start).SpySwapAt);
        Assert.Equal([CurrentRole.None, CurrentRole.None, CurrentRole.Spying], BlueTeam(start).Members.Select(m => m.Role));
        Assert.Null(start.Match.Teams[0].SpySwapAt); // a single member team has no spy

        // The spy role goes in reverse member order; the swap after the end of the match is not shown
        Wait(TimeSpan.FromMinutes(3));
        var swapped = await Screen.WaitForAsync(v => BlueTeam(v).Members[1].Role == CurrentRole.Spying);
        Assert.Equal(T0.AddMinutes(6), BlueTeam(swapped).SpySwapAt);
        Wait(TimeSpan.FromMinutes(3));
        Assert.Null(BlueTeam(await Screen.WaitForAsync(v => BlueTeam(v).Members[0].Role == CurrentRole.Spying)).SpySwapAt);
    }

    [Fact]
    public async Task Ending_can_be_undone_and_certifying_starts_the_break()
    {
        await using var referee = await LiveClient.JoinAsync(Server, EventId, ViewRole.Referee, RefereeToken);
        await StartMatchAsync();
        var coins = Rule("Coins collected").Id;
        await ScoreAsync(Orange, coins).OkAsync();
        Wait(TimeSpan.FromMinutes(5));
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { }).OkAsync();
        Assert.Equal(EndReason.Referee, (await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchEnded)).Match!.EndReason);

        // "Undo": the time continues from where it stopped
        Wait(TimeSpan.FromMinutes(1));
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/resume", new { }).OkAsync();
        var resumed = await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchRunning);
        Assert.Equal((300d, T0.AddMinutes(26)), (resumed.Match!.ElapsedSeconds, resumed.Match.EndsAt));
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/resume", new { }).ProblemAsync(HttpStatusCode.BadRequest, "match.notEnded");
        await Referee.PostAsync($"{RefereeUrl}/match/certify", null).ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { }).ProblemAsync(HttpStatusCode.BadRequest, "match.notEnded");

        // A pending report blocks the certification
        var claim = Guid.NewGuid();
        await Blue.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = claim, ruleId = Rule("Reach the summit").Id }).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { }).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { }).ProblemAsync(HttpStatusCode.BadRequest, "claims.pending");
        await Referee.PutAsJsonAsync($"{RefereeUrl}/claims/{claim}", new { approve = true }).OkAsync();

        // The referee's adjustments count, the break starts
        Wait(TimeSpan.FromMinutes(1));
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { adjustments = new Dictionary<Guid, Dictionary<Guid, int>> { [OrangeId] = new() { [coins] = 2 } } }).OkAsync();
        var certified = await referee.WaitForAsync(v => v.Phase == EventPhase.Break);
        Assert.Equal((3, 2, 30), (Line(certified, OrangeId, coins).Counted, Line(certified, OrangeId, coins).Adjustment, certified.Match!.Teams[0].Total));
        Assert.Equal((MatchStatus.Certified, T0.AddMinutes(7)), (certified.Match.Status, certified.Match.CompletedAt));
        var result = certified.Agenda[0].Result!;
        Assert.Equal((30, 300, false), (result.Scores[OrangeId], result.Scores[BlueId], result.IsDraw));
        Assert.Equal([BlueId], result.Winners);
        Assert.Equal((30, 300), (certified.Teams[0].Total, certified.Teams[1].Total));
        Assert.Equal((0, 1), (certified.Teams[0].MatchesWon, certified.Teams[1].MatchesWon));
        Assert.Null(certified.Referee!.LastDecision); // no current match any more
        Assert.Equal(T0.AddMinutes(17), certified.Break!.EndsAt);
    }

    [Fact]
    public async Task A_match_set_to_start_at_schedule_starts_when_the_break_ends()
    {
        await StartMatchAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { }).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { }).OkAsync();
        await Screen.WaitForAsync(v => v.Phase == EventPhase.Break);

        // −1 min on the break, then "Start at 17:39"
        await Referee.PostAsJsonAsync($"{RefereeUrl}/break/adjust", new { seconds = -60 }).OkAsync();
        await Referee.PutAsJsonAsync($"{RefereeUrl}/match/start-at-schedule", new { on = true }).OkAsync();
        var scheduled = await Screen.WaitForAsync(v => v.Agenda[2].StartAtSchedule);
        Assert.Equal(T0.AddMinutes(9), scheduled.Agenda[2].ScheduledStart);
        Assert.Equal(T0.AddMinutes(9), scheduled.Break!.EndsAt);

        Wait(TimeSpan.FromMinutes(9));
        var second = await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchRunning);
        Assert.Equal((2, T0.AddMinutes(9)), (second.Match!.Number, second.Match.StartedAt));
        Assert.Null(second.Break);
        Assert.Equal(0, second.Match.Teams[0].Before);
    }

    [Fact]
    public async Task Without_a_schedule_the_screen_shows_starting_soon_until_the_referee_starts()
    {
        await StartMatchAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { }).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { }).OkAsync();
        await Referee.PutAsJsonAsync($"{RefereeUrl}/match/start-at-schedule", new { on = true }).OkAsync();
        await Referee.PutAsJsonAsync($"{RefereeUrl}/match/start-at-schedule", new { on = false }).OkAsync();
        await Screen.WaitForAsync(v => v.Phase == EventPhase.Break && !v.Agenda[2].StartAtSchedule);

        Wait(TimeSpan.FromMinutes(11));
        var waiting = await Screen.WaitForAsync(v => v.Phase == EventPhase.WaitingForMatch);
        Assert.Null(waiting.Break);
        Assert.Equal(ItemStatus.Done, waiting.Agenda[1].Status);

        await Referee.PostAsync($"{RefereeUrl}/match/start", null).OkAsync();
        await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchRunning && v.Match!.Number == 2);
    }

    [Fact]
    public async Task Finishing_hides_the_totals_until_the_winner_is_revealed()
    {
        await using var phone = await LiveClient.JoinAsync(Server, EventId, ViewRole.Team, OrangeToken);
        await using var referee = await LiveClient.JoinAsync(Server, EventId, ViewRole.Referee, RefereeToken);
        await StartMatchAsync();
        await ScoreAsync(Orange, Rule("Coins collected").Id).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { }).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { }).OkAsync();
        await Referee.PostAsync($"{RefereeUrl}/finish", null).ProblemAsync(HttpStatusCode.BadRequest, "event.matchesLeft");
        await Referee.PostAsync($"{RefereeUrl}/reveal", null).ProblemAsync(HttpStatusCode.BadRequest, "event.notFinished");

        // The second match is removed from the agenda, the event is finished
        await Referee.PostAsJsonAsync($"{RefereeUrl}/agenda", new { changes = new[] { new { op = "remove", itemId = Event.Matches.Last().Id } } }).OkAsync();
        await Referee.PostAsync($"{RefereeUrl}/finish", null).OkAsync();
        var finished = await Screen.WaitForAsync(v => v.Phase == EventPhase.Finished);
        Assert.All(finished.Teams, t => Assert.Null(t.Total));
        Assert.Null(finished.Winners);
        Assert.Equal(1, finished.Teams[0].MatchesWon);
        Assert.Null((await phone.WaitForAsync(v => v.Phase == EventPhase.Finished)).Teams[0].Total);
        Assert.Equal(10, (await referee.WaitForAsync(v => v.Phase == EventPhase.Finished)).Teams[0].Total);
        await ScoreAsync(Orange, Rule("Coins collected").Id).ProblemAsync(HttpStatusCode.BadRequest, "score.matchOver");
        // The event cards are open to anyone: only the admin sees the totals before the reveal
        Assert.All((await Server.Client().GetFromJsonAsync<List<EventSummary>>("/api/admin/events", DomainJson.Options))!.Single().Teams, t => Assert.Null(t.Total));
        var admin = Server.Client(await Server.AdminTokenAsync());
        Assert.Equal([10, 0], (await admin.GetFromJsonAsync<List<EventSummary>>("/api/admin/events", DomainJson.Options))!.Single().Teams.Select(t => t.Total));

        await Referee.PostAsync($"{RefereeUrl}/reveal", null).OkAsync();
        var revealed = await Screen.WaitForAsync(v => v.Phase == EventPhase.Revealed);
        Assert.Equal([OrangeId], revealed.Winners);
        Assert.Equal((10, 0), (revealed.Teams[0].Total, revealed.Teams[1].Total));
        await Referee.PostAsync($"{RefereeUrl}/reveal", null).ProblemAsync(HttpStatusCode.BadRequest, "event.revealed");
        Assert.Equal([10, 0], (await Server.Client().GetFromJsonAsync<List<EventSummary>>("/api/admin/events", DomainJson.Options))!.Single().Teams.Select(t => t.Total));
    }

    [Fact]
    public async Task A_command_sent_again_with_its_request_id_runs_once()
    {
        Task<HttpResponseMessage> AddTimeAsync(string id)
        {
            var request = new HttpRequestMessage(HttpMethod.Post, $"{RefereeUrl}/match/time") { Content = JsonContent.Create(new { seconds = 300 }) };
            request.Headers.Add(EventCommands.RequestIdHeader, id);
            return Referee.SendAsync(request);
        }

        // "+5 min" refused before the match: sent again once the match runs, it is refused again
        var early = Guid.NewGuid().ToString();
        await AddTimeAsync(early).ProblemAsync(HttpStatusCode.BadRequest, "match.notRunning");
        await StartMatchAsync();
        await AddTimeAsync(early).ProblemAsync(HttpStatusCode.BadRequest, "match.notRunning");

        var id = Guid.NewGuid().ToString();
        for (var i = 0; i < 2; i++) await AddTimeAsync(id).OkAsync();
        Assert.Equal(1800, (await Screen.WaitForAsync(v => v.Match!.LengthSeconds > 1500)).Match!.LengthSeconds);
        // A change of time is at most an hour
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/time", new { seconds = int.MaxValue }).ProblemAsync(HttpStatusCode.BadRequest, "time.tooMuch");

        // The same id with another command runs that command; a header which is not an id is refused
        using var other = new HttpRequestMessage(HttpMethod.Post, $"{RefereeUrl}/match/start");
        other.Headers.Add(EventCommands.RequestIdHeader, id);
        await Referee.SendAsync(other).ProblemAsync(HttpStatusCode.BadRequest, "match.noneToStart");
        using var broken = new HttpRequestMessage(HttpMethod.Post, $"{RefereeUrl}/match/time") { Content = JsonContent.Create(new { seconds = 300 }) };
        broken.Headers.Add(EventCommands.RequestIdHeader, "not-a-guid");
        await Referee.SendAsync(broken).ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");
        Assert.Equal(1800, Screen.Latest!.Match!.LengthSeconds);
    }
}
