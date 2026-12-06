using System.Net;
using System.Net.Http.Json;
using Gameboard.Domain.Events;
using Gameboard.Domain.Logic;
using Gameboard.Server.Api;
using Gameboard.Server.Live;

namespace Gameboard.Server.Tests.Api;

/// <summary>The team phones' scoring and objective reports, and the referee's decisions, seen on the live views.</summary>
public sealed class ScoringTests : EventTest
{
    [Fact]
    public async Task Scores_count_once_per_entry_and_the_minus_removes_the_last_one()
    {
        await using var phone = await LiveClient.JoinAsync(Server, EventId, ViewRole.Team, OrangeToken);
        var coins = Rule("Coins collected").Id;
        await ScoreAsync(Orange, coins).ProblemAsync(HttpStatusCode.BadRequest, "score.locked");
        await StartMatchAsync();

        // The same entry sent again (a retry after a reconnect) is counted once
        var entry = Guid.NewGuid();
        await ScoreAsync(Orange, coins, entry).OkAsync();
        await ScoreAsync(Orange, coins, entry).OkAsync();
        var view = await Screen.WaitForAsync(v => Line(v, OrangeId, coins).Reported == 1);
        Assert.Equal(10, view.Match!.Teams[0].Total);
        // Hot seat: per member points go to the current player
        var anna = Event.Teams[0].Members[0].Id;
        Assert.Equal((anna, 10, CurrentRole.PlayerAndSpy), (view.Match.Teams[0].Members[0].MemberId, view.Match.Teams[0].Members[0].Score, view.Match.Teams[0].Members[0].Role));
        Assert.Equal(new ScoreEventView(entry, Sample.T0, OrangeId, anna, 10), Assert.Single(view.Match.Log!));
        Assert.Equal(10, view.Teams[0].Total);

        // The team's phone sees its own report in detail, the other team's total only
        var teamView = await phone.WaitForAsync(v => v.Match!.Teams[0].Total == 10);
        Assert.NotNull(teamView.Match!.Teams[0].Rules);
        Assert.Null(teamView.Match.Teams[1].Rules);
        Assert.Null(teamView.Match.Log);

        await Orange.PostAsync($"{MatchUrl}/rules/{coins}/remove-last", null).OkAsync();
        await Screen.WaitForAsync(v => Line(v, OrangeId, coins).Reported == 0);
        await Orange.PostAsync($"{MatchUrl}/rules/{coins}/remove-last", null).ProblemAsync(HttpStatusCode.BadRequest, "score.nothingToRemove");

        // Limits, objectives, unknown and switched off rules
        for (var i = 0; i < 20; i++) await ScoreAsync(Orange, coins).OkAsync();
        await ScoreAsync(Orange, coins).ProblemAsync(HttpStatusCode.BadRequest, "score.limitReached");
        await ScoreAsync(Orange, Rule("Reach the summit").Id).ProblemAsync(HttpStatusCode.BadRequest, "score.objective");
        await ScoreAsync(Orange, Rule("Old rule").Id).ProblemAsync(HttpStatusCode.NotFound, "rule.notFound");
        await ScoreAsync(Orange, Guid.NewGuid()).ProblemAsync(HttpStatusCode.NotFound, "rule.notFound");
        await Orange.PostAsJsonAsync($"{MatchUrl}/scores", new { ruleId = coins }).ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");
        Assert.Equal(200, (await Screen.WaitForAsync(v => Line(v, OrangeId, coins).Reported == 20)).Match!.Teams[0].Total);
    }

    [Fact]
    public async Task Commands_answer_with_the_revision_whose_view_shows_them()
    {
        await using var phone = await LiveClient.JoinAsync(Server, EventId, ViewRole.Team, OrangeToken);
        await StartMatchAsync();
        var coins = Rule("Coins collected").Id;
        var request = Guid.NewGuid();

        var answer = await SendScoreAsync(request, Guid.NewGuid());
        var version = long.Parse(Assert.Single(answer.Headers.GetValues(EventCommands.VersionHeader)));
        var view = await phone.WaitForAsync(v => v.Version >= version);
        Assert.Equal(1, view.Match!.Teams[0].Rules!.Single(r => r.RuleId == coins).Reported);

        // A repeated request (its answer was lost) names a revision which has it too
        var again = await SendScoreAsync(request, Guid.NewGuid());
        Assert.True(long.Parse(Assert.Single(again.Headers.GetValues(EventCommands.VersionHeader))) >= version);

        Task<HttpResponseMessage> SendScoreAsync(Guid requestId, Guid entryId)
        {
            var message = new HttpRequestMessage(HttpMethod.Post, $"{MatchUrl}/scores") { Content = JsonContent.Create(new { entryId, ruleId = coins }) };
            message.Headers.Add(EventCommands.RequestIdHeader, requestId.ToString());
            return Orange.SendAsync(message).OkAsync();
        }
    }

    [Fact]
    public async Task A_command_made_in_a_match_never_lands_in_the_next_one()
    {
        // Both matches play the sample game, so the rule ids are the same
        await StartMatchAsync();
        var first = MatchUrlOf(PhoneMatchId);
        var (coins, falls, summit) = (Rule("Coins collected").Id, Rule("Falls").Id, Rule("Reach the summit").Id);
        var counted = Guid.NewGuid();
        await ScoreAsync(Orange, coins, counted).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { }).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { }).OkAsync();

        // A "Falls" tap made offline at the end of the match, sent during the break and again in the next match
        var late = Guid.NewGuid();
        await Orange.PostAsJsonAsync($"{first}/scores", new { entryId = late, ruleId = falls }).ProblemAsync(HttpStatusCode.BadRequest, "score.matchOver");
        await Referee.PostAsync($"{RefereeUrl}/match/start", null).OkAsync();
        await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchRunning && v.Match!.Number == 2);
        await Orange.PostAsJsonAsync($"{first}/scores", new { entryId = late, ruleId = falls }).ProblemAsync(HttpStatusCode.BadRequest, "score.matchOver");
        await Orange.PostAsync($"{first}/rules/{coins}/remove-last", null).ProblemAsync(HttpStatusCode.BadRequest, "score.matchOver");
        await Orange.PostAsJsonAsync($"{first}/claims", new { entryId = Guid.NewGuid(), ruleId = summit }).ProblemAsync(HttpStatusCode.BadRequest, "score.matchOver");
        await Orange.DeleteAsync($"{first}/claims/{summit}").ProblemAsync(HttpStatusCode.BadRequest, "score.matchOver");
        await Orange.PostAsJsonAsync($"{MatchUrlOf(Guid.NewGuid())}/scores", new { entryId = Guid.NewGuid(), ruleId = coins }).ProblemAsync(HttpStatusCode.NotFound, "agenda.notFound");

        // The entry counted in the first match, sent again (its answer was lost): ignored, whichever match it names
        await Orange.PostAsJsonAsync($"{first}/scores", new { entryId = counted, ruleId = coins }).OkAsync();
        await ScoreAsync(Orange, coins, counted).OkAsync();
        await ScoreAsync(Blue, coins).OkAsync();
        var view = await Screen.WaitForAsync(v => v.Match!.Teams[1].Total == 10);
        Assert.Equal((2, 0, 0), (view.Match!.Number, view.Match.Teams[0].Total, Line(view, OrangeId, coins).Reported));
        Assert.Equal(10, view.Teams[0].Total); // the first match's entry, once
    }

    [Fact]
    public async Task Members_are_picked_for_per_member_rules_without_hot_seat()
    {
        // The second match is played without hot seat
        var game = Event.Matches.Last().Game.Clone();
        game.HotSeatInterval = TimeSpan.Zero;
        game.SpySwapInterval = TimeSpan.Zero;
        await Referee.PostAsJsonAsync($"{RefereeUrl}/agenda", new
        {
            changes = new object[] { new { op = "game", itemId = Event.Matches.First().Id, game } }
        }).OkAsync();
        await StartMatchAsync();

        var anna = Event.Teams[0].Members[0].Id;
        var enemies = Rule("Enemies defeated").Id;
        await ScoreAsync(Orange, enemies, memberId: anna).OkAsync();
        await ScoreAsync(Orange, enemies).OkAsync(); // "Team only"
        var view = await Screen.WaitForAsync(v => Line(v, OrangeId, enemies).Reported == 2);
        Assert.Equal(25, view.Match!.Teams[0].Members[0].Score);
        Assert.Null(view.Match.Round);
        Assert.Equal(CurrentRole.None, view.Match.Teams[0].Members[0].Role);

        // A switched off member cannot score
        await Orange.PutAsJsonAsync($"{TeamUrl}/members", new { members = new[] { new { id = anna, name = "Anna", isActive = false } } }).OkAsync();
        await ScoreAsync(Orange, enemies, memberId: anna).ProblemAsync(HttpStatusCode.BadRequest, "member.inactive");
        await ScoreAsync(Orange, enemies, memberId: Guid.NewGuid()).ProblemAsync(HttpStatusCode.NotFound, "member.notFound");
    }

    [Fact]
    public async Task Objectives_are_reported_decided_and_undone()
    {
        await using var referee = await LiveClient.JoinAsync(Server, EventId, ViewRole.Referee, RefereeToken);
        await StartMatchAsync();
        var summit = Rule("Reach the summit").Id;
        Wait(TimeSpan.FromSeconds(5));

        var report = Guid.NewGuid();
        await Orange.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = report, ruleId = summit }).OkAsync();
        await Orange.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = report, ruleId = summit }).OkAsync(); // sent again
        await Orange.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = Guid.NewGuid(), ruleId = summit }).ProblemAsync(HttpStatusCode.BadRequest, "claim.exists");
        await Orange.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = Guid.NewGuid(), ruleId = Rule("Coins collected").Id }).ProblemAsync(HttpStatusCode.BadRequest, "claim.notObjective");
        var pending = await referee.WaitForAsync(v => v.Referee!.Claims.Count == 1);
        Assert.Equal((report, OrangeId, summit, ClaimStatus.Pending), (pending.Referee!.Claims[0].EntryId, pending.Referee.Claims[0].TeamId, pending.Referee.Claims[0].RuleId, pending.Referee.Claims[0].Status));
        Assert.Equal(5, pending.Referee.Claims[0].MatchSeconds); // reported 5 s into the match
        Assert.Equal((ClaimStatus.Pending, 0), (Line(pending, OrangeId, summit).Claim, Line(pending, OrangeId, summit).Points));

        // Reported by mistake: the team cancels, until the referee decided
        await Orange.DeleteAsync($"{MatchUrl}/claims/{summit}").OkAsync();
        await referee.WaitForAsync(v => v.Referee!.Claims.Count == 0);
        await Orange.DeleteAsync($"{MatchUrl}/claims/{summit}").ProblemAsync(HttpStatusCode.BadRequest, "claim.notPending");

        var second = Guid.NewGuid();
        await Orange.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = second, ruleId = summit }).OkAsync();
        Wait(TimeSpan.FromSeconds(5));
        await Referee.PutAsJsonAsync($"{RefereeUrl}/claims/{second}", new { approve = true }).OkAsync();
        var approved = await referee.WaitForAsync(v => v.Referee!.LastDecision?.EntryId == second);
        Assert.Equal((ClaimStatus.Approved, 300, true, 100), (Line(approved, OrangeId, summit).Claim, Line(approved, OrangeId, summit).Points, Line(approved, OrangeId, summit).IsFirst, Line(approved, OrangeId, summit).Bonus));
        Assert.Equal(5, Line(approved, OrangeId, summit).ClaimMatchSeconds); // the team reported it 5 s into the match
        Assert.Equal(Sample.T0.AddSeconds(10), approved.Match!.Log!.Single().Time); // at the decision
        await Referee.PutAsJsonAsync($"{RefereeUrl}/claims/{second}", new { approve = false }).ProblemAsync(HttpStatusCode.BadRequest, "claim.decided");
        await Orange.DeleteAsync($"{MatchUrl}/claims/{summit}").ProblemAsync(HttpStatusCode.BadRequest, "claim.notPending");

        // Undo, then reject: the bonus is free for the other team
        await Referee.DeleteAsync($"{RefereeUrl}/claims/{second}").OkAsync();
        await referee.WaitForAsync(v => v.Referee!.Claims.Count == 1 && v.Referee.LastDecision is null);
        await Referee.DeleteAsync($"{RefereeUrl}/claims/{second}").ProblemAsync(HttpStatusCode.BadRequest, "claim.notDecided");
        await Referee.PutAsJsonAsync($"{RefereeUrl}/claims/{second}", new { approve = false }).OkAsync();
        var rejected = await Screen.WaitForAsync(v => Line(v, OrangeId, summit).Claim == ClaimStatus.Rejected);
        Assert.Empty(rejected.Match!.Log!);
        await Referee.PutAsJsonAsync($"{RefereeUrl}/claims/{Guid.NewGuid()}", new { approve = true }).ProblemAsync(HttpStatusCode.NotFound, "claim.notFound");

        // Reported again and cancelled: no claim (not the earlier rejection)
        await Orange.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = Guid.NewGuid(), ruleId = summit }).OkAsync();
        await Screen.WaitForAsync(v => Line(v, OrangeId, summit).Claim == ClaimStatus.Pending);
        await Orange.DeleteAsync($"{MatchUrl}/claims/{summit}").OkAsync();
        var cancelled = await Screen.WaitForAsync(v => Line(v, OrangeId, summit).Claim is null);
        Assert.Null(Line(cancelled, OrangeId, summit).ClaimMatchSeconds);
    }

    [Fact]
    public async Task All_teams_finishing_prompts_the_referee()
    {
        await using var referee = await LiveClient.JoinAsync(Server, EventId, ViewRole.Referee, RefereeToken);
        await StartMatchAsync();
        var finish = Rule("Finish the level").Id;
        var orangeClaim = Guid.NewGuid();
        var blueClaim = Guid.NewGuid();
        await Orange.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = orangeClaim, ruleId = finish }).OkAsync();
        await Blue.PostAsJsonAsync($"{MatchUrl}/claims", new { entryId = blueClaim, ruleId = finish }).OkAsync();
        await Referee.PutAsJsonAsync($"{RefereeUrl}/claims/{orangeClaim}", new { approve = true }).OkAsync();
        await Referee.PutAsJsonAsync($"{RefereeUrl}/claims/{blueClaim}", new { approve = true }).OkAsync();
        await referee.WaitForAsync(v => v.Referee!.IsFinishPromptShown);

        await Referee.PostAsync($"{RefereeUrl}/match/keep-playing", null).OkAsync();
        await referee.WaitForAsync(v => !v.Referee!.IsFinishPromptShown);

        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { reason = "timeUp" }).ProblemAsync(HttpStatusCode.BadRequest, "request.invalid");
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { reason = "allFinished" }).OkAsync();
        var ended = await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchEnded);
        Assert.Equal((MatchStatus.Ended, EndReason.AllFinished, Sample.T0), (ended.Match!.Status, ended.Match.EndReason, ended.Match.EndedAt));
        Assert.True(ended.Match.IsTiePending is false && ended.Match.EndsAt is null);
        await ScoreAsync(Orange, Rule("Coins collected").Id).ProblemAsync(HttpStatusCode.BadRequest, "score.locked");
        await Referee.PostAsync($"{RefereeUrl}/match/keep-playing", null).OkAsync(); // nothing to dismiss any more, harmless
    }

    [Fact]
    public async Task Streaks_are_worked_out_from_the_log_and_follow_the_removals_and_corrections()
    {
        await using var referee = await LiveClient.JoinAsync(Server, EventId, ViewRole.Referee, RefereeToken);
        await using var phone = await LiveClient.JoinAsync(Server, EventId, ViewRole.Team, OrangeToken);
        await StartMatchAsync();
        var (enemies, combo) = (Rule("Enemies defeated").Id, Rule("Combo streak").Id);
        var anna = Event.Teams[0].Members[0].Id;

        // The team cannot report a streak, nor take one off
        await ScoreAsync(Orange, combo).ProblemAsync(HttpStatusCode.BadRequest, "score.streak");
        await Orange.PostAsync($"{MatchUrl}/rules/{combo}/remove-last", null).ProblemAsync(HttpStatusCode.BadRequest, "score.streak");
        // A streak reported by hand in an earlier version is ignored
        await Server.UpdateEventAsync(EventId, ev =>
        {
            ev.CurrentMatch!.State.Log.Add(new ScoreEntry { Id = Guid.NewGuid(), Time = Sample.T0, TeamId = OrangeId, RuleId = combo, MemberId = anna });
            return true;
        });

        // Five enemies within 10 s: a combo streak, for Anna who played (and started it)
        var first = Guid.NewGuid();
        await ScoreAsync(Orange, enemies, first).OkAsync();
        for (var i = 0; i < 4; i++) await ScoreAsync(Orange, enemies).OkAsync();
        var view = await Screen.WaitForAsync(v => Line(v, OrangeId, combo).Counted == 1);
        Assert.Equal((5 * 25 + 50, 5 * 25 + 50), (view.Match!.Teams[0].Total, view.Teams[0].Total));
        Assert.Equal(5 * 25 + 50, view.Match.Teams[0].Members[0].Score);
        Assert.Equal(6, view.Match.Log!.Count);
        var streak = Assert.Single(view.Match.Log, e => e.Points == 50);
        Assert.Equal((Sample.T0, OrangeId, (Guid?)anna), (streak.Time, streak.TeamId, streak.MemberId));
        Assert.DoesNotContain(view.Match.Log, e => e.Id != streak.Id && e.Points != 25);
        Assert.Null(Line(view, OrangeId, combo).StreakCounts);
        Assert.Equal(1, Line(await phone.WaitForAsync(v => v.Match!.Teams[0].Total == 175), OrangeId, combo).Reported);
        // The referee's certification knows what taking off enemies does to it
        var refereeView = await referee.WaitForAsync(v => v.Match!.Teams[0].Total == 175);
        Assert.Equal([1, 0, 0, 0, 0, 0], Line(refereeView, OrangeId, combo).StreakCounts!);
        Assert.Null(Line(refereeView, OrangeId, enemies).StreakCounts);

        // The minus takes off the latest enemy: the streak dissolves, and forms again with the next one
        await Orange.PostAsync($"{MatchUrl}/rules/{enemies}/remove-last", null).OkAsync();
        view = await Screen.WaitForAsync(v => Line(v, OrangeId, enemies).Reported == 4);
        Assert.Equal((0, 100), (Line(view, OrangeId, combo).Counted, view.Match!.Teams[0].Total));
        Assert.DoesNotContain(view.Match.Log!, e => e.Points == 50);
        await ScoreAsync(Orange, enemies).OkAsync();
        view = await Screen.WaitForAsync(v => Line(v, OrangeId, combo).Counted == 1);
        // A new event: the scoreboard celebrates it again
        Assert.NotEqual(streak.Id, Assert.Single(view.Match!.Log!, e => e.Points == 50).Id);

        // The referee corrects the action, not the streak; one enemy less leaves no streak
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/end", new { }).OkAsync();
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { adjustments = new Dictionary<Guid, Dictionary<Guid, int>> { [OrangeId] = new() { [combo] = -1 } } })
            .ProblemAsync(HttpStatusCode.BadRequest, "adjust.streak");
        await Referee.PostAsJsonAsync($"{RefereeUrl}/match/certify", new { adjustments = new Dictionary<Guid, Dictionary<Guid, int>> { [OrangeId] = new() { [enemies] = -1 } } }).OkAsync();
        view = await Screen.WaitForAsync(v => v.Match!.Status == MatchStatus.Certified);
        Assert.Equal((0, 100, 100), (Line(view, OrangeId, combo).Counted, view.Match!.Teams[0].Total, view.Teams[0].Total));
    }
}
