using Gameboard.Domain.Events;
using Gameboard.Domain.Logic;
using static Gameboard.Domain.Tests.TestData;

namespace Gameboard.Domain.Tests;

public sealed class ScoringTests
{
    private readonly TestData data = new();

    [Fact]
    public void Counted_rules_add_points_per_instance_and_negative_rules_subtract()
    {
        var (ev, orange, _, match) = data.Started();
        ev.Add(orange, match.RuleNamed("Coins collected"), At(1), times: 18);
        ev.Add(orange, match.RuleNamed("Enemies defeated"), At(2), times: 3);
        ev.Add(orange, match.RuleNamed("Combo streak"), At(3));
        ev.Add(orange, match.RuleNamed("Falls"), At(4), times: 6);

        Assert.Equal(180 + 75 + 50 - 120, match.Score(orange.Id).Total);
    }

    [Fact]
    public void Limit_rejects_instances_over_it()
    {
        var (ev, orange, _, match) = data.Started();
        var coins = match.RuleNamed("Coins collected");
        ev.Add(orange, coins, At(1), times: 20);

        var error = Assert.Throws<DomainException>(() => ev.Add(orange, coins, At(2)));
        Assert.Equal("score.limitReached", error.Code);
        Assert.Equal(200, match.Score(orange.Id).Total);
    }

    [Fact]
    public void Limit_caps_referee_adjustments_too()
    {
        var (ev, orange, _, match) = data.Started();
        var coins = match.RuleNamed("Coins collected");
        ev.Add(orange, coins, At(1), times: 19);
        ev.EndMatch(EndReason.Referee, At(5));
        ev.Certify(orange, coins, 5, At(6));

        Assert.Equal(20 * 10, match.Score(orange.Id).Total);
    }

    [Fact]
    public void Minus_removes_the_last_instance()
    {
        var (ev, orange, _, match) = data.Started();
        var enemies = match.RuleNamed("Enemies defeated");
        ev.Add(orange, enemies, At(1), times: 2);
        ev.RemoveScore(orange.Id, enemies.Id, At(2));

        Assert.Equal(1, match.ReportedCount(orange.Id, enemies.Id));
        Assert.Single(match.State.Log, e => e.RemovedAt is not null);
        Assert.Throws<DomainException>(() =>
        {
            ev.RemoveScore(orange.Id, enemies.Id, At(3));
            ev.RemoveScore(orange.Id, enemies.Id, At(3));
        });
    }

    [Fact]
    public void An_entry_sent_twice_counts_once()
    {
        var (ev, orange, _, match) = data.Started();
        var id = NewId();
        var coins = match.RuleNamed("Coins collected");

        Assert.True(ev.AddScore(ev.PhoneMatchId(), id, orange.Id, coins.Id, null, At(1)));
        Assert.False(ev.AddScore(ev.PhoneMatchId(), id, orange.Id, coins.Id, null, At(1, 2)));
        Assert.Equal(1, match.ReportedCount(orange.Id, coins.Id));
    }

    [Fact]
    public void A_command_made_in_an_earlier_match_does_not_land_in_the_next_one()
    {
        // Both matches play the same game, so the rule ids are the same
        var (ev, orange, _, first) = data.Started();
        var coins = first.RuleNamed("Coins collected");
        var summit = first.RuleNamed("Reach the summit");
        var counted = NewId();
        Assert.True(ev.AddScore(first.Id, counted, orange.Id, coins.Id, null, At(1)));
        var claim = ev.Report(orange, summit, At(2));
        ev.DecideClaim(claim, approve: true, At(3));
        ev.EndMatch(EndReason.Referee, At(5));
        ev.Certify(At(6));

        // During the break the next match has not started
        var second = ev.Matches.Last();
        Assert.Equal("score.locked", Assert.Throws<DomainException>(() => ev.AddScore(second.Id, NewId(), orange.Id, coins.Id, null, At(7))).Code);
        Assert.Equal("match.notRunning", Assert.Throws<DomainException>(() => ev.CancelReport(second.Id, orange.Id, summit.Id, At(7))).Code);
        Assert.Equal("score.matchOver", Assert.Throws<DomainException>(() => ev.AddScore(first.Id, NewId(), orange.Id, coins.Id, null, At(7))).Code);

        ev.StartMatch(At(20));
        // Entries counted in the first match and sent again are ignored, whichever match they name
        Assert.False(ev.AddScore(first.Id, counted, orange.Id, coins.Id, null, At(21)));
        Assert.False(ev.AddScore(second.Id, counted, orange.Id, coins.Id, null, At(21)));
        Assert.False(ev.ReportObjective(first.Id, claim, orange.Id, summit.Id, At(21)));
        // Commands made in the first match which did not arrive in time are refused
        var over = new Action[]
        {
            () => ev.AddScore(first.Id, NewId(), orange.Id, coins.Id, null, At(21)),
            () => ev.RemoveScore(first.Id, orange.Id, coins.Id, At(21)),
            () => ev.ReportObjective(first.Id, NewId(), orange.Id, summit.Id, At(21)),
            () => ev.CancelReport(first.Id, orange.Id, summit.Id, At(21))
        };
        Assert.All(over, command => Assert.Equal("score.matchOver", Assert.Throws<DomainException>(command).Code));
        Assert.Equal("agenda.notFound", Assert.Throws<DomainException>(() => ev.AddScore(NewId(), NewId(), orange.Id, coins.Id, null, At(21))).Code);
        Assert.Equal(0, second.Score(orange.Id).Total);
        Assert.Equal(10 + 300, first.Score(orange.Id).Total);
    }

    [Fact]
    public void Objectives_count_only_when_approved()
    {
        var (ev, orange, _, match) = data.Started();
        var summit = match.RuleNamed("Reach the summit");
        var claim = ev.Report(orange, summit, At(15));
        Assert.Equal(0, match.Score(orange.Id).Total);

        ev.DecideClaim(claim, approve: true, At(16));
        Assert.Equal(200 + 100, match.Score(orange.Id).Total);

        ev.UndoDecision(claim);
        Assert.Equal(0, match.Score(orange.Id).Total);
    }

    [Fact]
    public void An_objective_can_be_reported_once_but_again_after_a_rejection()
    {
        var (ev, orange, _, match) = data.Started();
        var summit = match.RuleNamed("Reach the summit");
        var claim = ev.Report(orange, summit, At(10));

        Assert.Equal("claim.exists", Assert.Throws<DomainException>(() => ev.Report(orange, summit, At(11))).Code);
        ev.DecideClaim(claim, approve: false, At(12));
        var second = ev.Report(orange, summit, At(13));
        ev.DecideClaim(second, approve: true, At(14));

        Assert.Equal(300, match.Score(orange.Id).Total);
    }

    [Fact]
    public void A_pending_report_can_be_cancelled_a_decided_one_cannot()
    {
        var (ev, orange, _, match) = data.Started();
        var summit = match.RuleNamed("Reach the summit");
        ev.Report(orange, summit, At(10));
        ev.CancelReport(orange.Id, summit.Id, At(10, 30));
        Assert.Null(match.CurrentClaim(orange.Id, summit.Id));

        var claim = ev.Report(orange, summit, At(11));
        ev.DecideClaim(claim, approve: true, At(12));
        Assert.Equal("claim.notPending", Assert.Throws<DomainException>(() => ev.CancelReport(orange.Id, summit.Id, At(13))).Code);
    }

    [Fact]
    public void A_cancelled_report_after_a_rejected_one_leaves_no_claim()
    {
        // It used to show the earlier rejection, as if the referee had rejected the cancelled report
        var (ev, orange, _, match) = data.Started();
        var summit = match.RuleNamed("Reach the summit");
        ev.DecideClaim(ev.Report(orange, summit, At(10)), approve: false, At(11));
        ev.Report(orange, summit, At(12));
        ev.CancelReport(orange.Id, summit.Id, At(13));

        Assert.Null(match.CurrentClaim(orange.Id, summit.Id));
        Assert.Null(match.Score(orange.Id).Rules.Single(l => l.Rule.Id == summit.Id).Claim);
        ev.Report(orange, summit, At(14));
        Assert.Equal(ClaimStatus.Pending, match.CurrentClaim(orange.Id, summit.Id)!.Claim);
    }

    [Fact]
    public void First_team_bonus_goes_to_the_earliest_approved_claim_and_moves_after_a_rejection()
    {
        var (ev, orange, blue, match) = data.Started();
        var summit = match.RuleNamed("Reach the summit");
        var orangeClaim = ev.Report(orange, summit, At(10));
        var blueClaim = ev.Report(blue, summit, At(12));
        ev.DecideClaim(blueClaim, approve: true, At(13));
        ev.DecideClaim(orangeClaim, approve: true, At(14));

        Assert.Equal(300, match.Score(orange.Id).Total);
        Assert.Equal(200, match.Score(blue.Id).Total);

        // The earlier claim turns out to be wrong: the bonus moves to Blue
        ev.UndoDecision(orangeClaim);
        ev.DecideClaim(orangeClaim, approve: false, At(15));
        Assert.Equal(0, match.Score(orange.Id).Total);
        Assert.Equal(300, match.Score(blue.Id).Total);
        Assert.True(match.Score(blue.Id).Rules.Single(r => r.Rule.Id == summit.Id).IsFirst);
    }

    [Fact]
    public void Hot_seat_member_points_go_to_the_current_player()
    {
        var (ev, orange, _, match) = data.Started();
        var anna = orange.MemberNamed("Anna");
        var bence = orange.MemberNamed("Bence");
        ev.Add(orange, match.RuleNamed("Coins collected"), At(0, 30), member: bence.Id);

        Assert.Equal(10, match.MemberScore(orange.Id, anna.Id));
        Assert.Equal(0, match.MemberScore(orange.Id, bence.Id));
    }

    [Fact]
    public void Free_play_member_points_go_to_the_chosen_member_or_the_team_only()
    {
        var (ev, orange, _, match) = data.Started(data.Platformer(hotSeat: false));
        var csaba = orange.MemberNamed("Csaba");
        ev.Add(orange, match.RuleNamed("Enemies defeated"), At(1), member: csaba.Id);
        ev.Add(orange, match.RuleNamed("Enemies defeated"), At(2));
        ev.Add(orange, match.RuleNamed("Falls"), At(3), member: csaba.Id);

        Assert.Equal(25 - 20, match.MemberScore(orange.Id, csaba.Id));
        Assert.Equal(50 - 20, match.Score(orange.Id).Total);
    }

    [Fact]
    public void Switched_off_members_cannot_be_credited()
    {
        var (ev, orange, _, match) = data.Started(data.Platformer(hotSeat: false));
        var dora = orange.MemberNamed("Dóra");
        ev.SetMemberActive(orange.Id, dora.Id, false);

        Assert.Equal("member.inactive", Assert.Throws<DomainException>(() =>
            ev.Add(orange, match.RuleNamed("Enemies defeated"), At(1), member: dora.Id)).Code);
    }

    [Fact]
    public void Scoring_is_locked_during_breaks_and_after_the_end()
    {
        var (ev, orange, _, match) = data.Started(data.Platformer(hotSeat: false));
        var coins = match.RuleNamed("Coins collected");
        ev.RequestBreak(TimeSpan.FromMinutes(5), At(5));
        Assert.Equal("score.locked", Assert.Throws<DomainException>(() => ev.Add(orange, coins, At(6))).Code);

        ev.Advance(At(11));
        ev.Add(orange, coins, At(11));
        ev.EndMatch(EndReason.Referee, At(12));
        Assert.Equal("score.locked", Assert.Throws<DomainException>(() => ev.Add(orange, coins, At(13))).Code);
    }

    [Fact]
    public void Referee_adjustments_change_counted_rules_and_cannot_go_below_zero()
    {
        var (ev, orange, _, match) = data.Started();
        var falls = match.RuleNamed("Falls");
        ev.Add(orange, falls, At(1), times: 2);
        ev.EndMatch(EndReason.Referee, At(2));

        Assert.Equal("adjust.negative", Assert.Throws<DomainException>(() =>
            ev.Certify(orange, falls, -3, At(3))).Code);

        ev.Certify(orange, falls, -1, At(3));
        Assert.Equal(-20, match.Score(orange.Id).Total);
    }

    [Fact]
    public void Certification_needs_every_claim_decided()
    {
        var (ev, orange, _, match) = data.Started();
        var claim = ev.Report(orange, match.RuleNamed("Reach the summit"), At(5));
        ev.EndMatch(EndReason.Referee, At(6));

        Assert.Equal("claims.pending", Assert.Throws<DomainException>(() => ev.Certify(At(7))).Code);
        ev.DecideClaim(claim, approve: true, At(7));
        ev.Certify(At(8));
        Assert.True(match.State.IsCertified);
    }

    [Fact]
    public void Member_scores_count_live_entries_and_approved_objectives_of_the_member()
    {
        var game = data.Platformer();
        game.Rules.Single(r => r.Name == "Reach the summit").IsPerMember = true;
        var (ev, orange, blue, match) = data.Started(game);
        var anna = orange.MemberNamed("Anna");
        var coins = match.RuleNamed("Coins collected");

        var claim = ev.Report(orange, match.RuleNamed("Reach the summit"), At(0, 10));
        ev.Add(orange, coins, At(0, 20), times: 2);
        ev.RemoveScore(orange.Id, coins.Id, At(0, 30));
        ev.Add(blue, coins, At(0, 40));
        Assert.Equal(10, match.MemberScore(orange.Id, anna.Id));

        ev.DecideClaim(claim, approve: true, At(0, 50));
        Assert.Equal(210, match.MemberScore(orange.Id, anna.Id));
    }

    [Fact]
    public void Cancelled_reports_do_not_earn_the_first_team_bonus()
    {
        var (ev, orange, blue, match) = data.Started();
        var summit = match.RuleNamed("Reach the summit");
        ev.DecideClaim(ev.Report(orange, match.RuleNamed("Finish the level"), At(1)), approve: true, At(1));
        ev.Report(orange, summit, At(2));
        ev.CancelReport(orange.Id, summit.Id, At(3));
        ev.DecideClaim(ev.Report(blue, summit, At(4)), approve: true, At(5));

        Assert.Equal(blue.Id, match.FirstClaim(summit.Id)!.TeamId);
    }

    [Fact]
    public void Only_games_with_a_finish_objective_detect_that_every_team_finished()
    {
        var game = data.Platformer();
        game.Rules.RemoveAll(r => r.Type == Games.RuleType.Finish);
        var (ev, _, _, match) = data.Started(game);
        Assert.False(match.AllTeamsFinished(ev.ActiveTeams.Select(t => t.Id)));

        var (_, _, _, withFinish) = data.Started();
        Assert.False(withFinish.AllTeamsFinished([]));
    }

    [Fact]
    public void Certification_ignores_cancelled_reports_and_takes_several_adjustments_per_team()
    {
        var (ev, orange, _, match) = data.Started();
        var coins = match.RuleNamed("Coins collected");
        var falls = match.RuleNamed("Falls");
        var summit = match.RuleNamed("Reach the summit");
        ev.Report(orange, summit, At(1));
        ev.CancelReport(orange.Id, summit.Id, At(2));
        ev.EndMatch(EndReason.Referee, At(3));

        ev.Certify(new Dictionary<Guid, Dictionary<Guid, int>> { [orange.Id] = new() { [coins.Id] = 2, [falls.Id] = 1 } }, At(4));
        Assert.Equal(2 * 10 - 20, match.Score(orange.Id).Total);
        Assert.Equal(2, match.State.Adjustments[orange.Id].Count);
    }

    [Fact]
    public void The_breakdown_shows_reported_adjusted_and_counted_instances_and_the_claims()
    {
        var (ev, orange, _, match) = data.Started();
        var coins = match.RuleNamed("Coins collected");
        var summit = match.RuleNamed("Reach the summit");
        ev.Add(orange, coins, At(1), times: 19);
        var claim = ev.Report(orange, summit, At(2));
        ev.DecideClaim(claim, approve: true, At(3));
        ev.EndMatch(EndReason.Referee, At(4));
        ev.Certify(orange, coins, 3, At(5));

        var lines = match.Score(orange.Id).Rules;
        var coinLine = lines.Single(l => l.Rule.Id == coins.Id);
        Assert.Equal((19, 3, 20, 200), (coinLine.Reported, coinLine.Adjustment, coinLine.Counted, coinLine.Points));
        var summitLine = lines.Single(l => l.Rule.Id == summit.Id);
        Assert.Equal((ClaimStatus.Approved, TimeSpan.FromMinutes(2), 1, 100), (summitLine.Claim, summitLine.ClaimMatchTime, summitLine.Counted, summitLine.Bonus));
    }
}
