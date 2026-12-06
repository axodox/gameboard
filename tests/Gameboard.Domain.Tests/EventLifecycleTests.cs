using Gameboard.Domain.Events;
using Gameboard.Domain.Logic;
using static Gameboard.Domain.Tests.TestData;

namespace Gameboard.Domain.Tests;

/// <summary>Teams and members, approval, registration, phases, results, finish and reveal.</summary>
public sealed class EventLifecycleTests
{
    private readonly TestData data = new();

    [Fact]
    public void Teams_need_unique_names_and_colors_and_a_free_slot()
    {
        var (ev, _, _) = data.Event();
        Assert.Equal("registration.full", Assert.Throws<DomainException>(() => ev.CreateTeam("Team Green", "#36D399", null)).Code);

        ev.MaxTeams = 3;
        Assert.Equal("team.nameTaken", Assert.Throws<DomainException>(() => ev.CreateTeam(" team orange ", "#36D399", null)).Code);
        Assert.Equal("team.colorTaken", Assert.Throws<DomainException>(() => ev.CreateTeam("Team Green", "#ff8a3d", null)).Code);
        Assert.Equal("team.nameRequired", Assert.Throws<DomainException>(() => ev.CreateTeam("  ", "#36D399", null)).Code);
        foreach (var color in new[] { "green", "#36D39", "#36D3990", "36D3990", "#36D39G" })
            Assert.Equal("team.colorInvalid", Assert.Throws<DomainException>(() => ev.CreateTeam("Team Green", color, null)).Code);
        Assert.Equal("Team Green", ev.CreateTeam(" Team Green ", "#36D399", null).Name);
    }

    [Fact]
    public void The_first_match_needs_two_approved_teams()
    {
        var (ev, orange, blue) = data.Event();
        Assert.Equal("teams.notApproved", Assert.Throws<DomainException>(() => ev.StartMatch(At(0))).Code);

        ev.ApproveTeam(orange.Id, true);
        ev.RemoveTeam(blue.Id);
        Assert.Equal("teams.notEnough", Assert.Throws<DomainException>(() => ev.StartMatch(At(0))).Code);
        Assert.Equal("team.notFound", Assert.Throws<DomainException>(() => ev.Team(blue.Id)).Code);
    }

    [Fact]
    public void Every_team_needs_a_member_who_plays()
    {
        var (ev, orange, blue) = data.Event();
        ev.ApproveTeam(orange.Id, true);
        ev.ApproveTeam(blue.Id, true);
        foreach (var member in blue.Members) ev.SetMemberActive(blue.Id, member.Id, false);
        Assert.Equal("teams.noMembers", ev.TeamsBlockingStart()!.Code);
        Assert.Equal("teams.noMembers", Assert.Throws<DomainException>(() => ev.StartMatch(At(0))).Code);

        // A team with no member at all, as a team setup or edit screen must not save it
        ev.CheckMembers(blue.Id);
        foreach (var member in blue.Members.ToList()) ev.DeleteMember(blue.Id, member.Id);
        Assert.Equal("team.noMembers", Assert.Throws<DomainException>(() => ev.CheckMembers(blue.Id)).Code);

        ev.AddMember(blue.Id, "Gergő");
        Assert.Null(ev.TeamsBlockingStart());
        ev.StartMatch(At(0));
    }

    [Fact]
    public void Approved_teams_cannot_be_removed_and_registration_closes_with_the_first_match()
    {
        var (ev, orange, blue) = data.Event();
        ev.ApproveTeam(orange.Id, true);
        Assert.Equal("team.approved", Assert.Throws<DomainException>(() => ev.RemoveTeam(orange.Id)).Code);

        ev.ApproveTeam(blue.Id, true);
        ev.StartMatch(At(0));
        Assert.False(ev.RegistrationOpen);
        Assert.Equal("registration.closed", Assert.Throws<DomainException>(() => ev.CreateTeam("Late", "#36D399", null)).Code);
        Assert.Equal("registration.closed", Assert.Throws<DomainException>(() => ev.ApproveTeam(blue.Id, false)).Code);
        Assert.Equal("registration.closed", Assert.Throws<DomainException>(() => ev.RemoveTeam(blue.Id)).Code);
    }

    [Fact]
    public void Members_are_edited_before_the_first_match_and_switched_off_later()
    {
        var (ev, orange, blue) = data.Event();
        var anna = orange.MemberNamed("Anna");
        ev.UpdateMember(orange.Id, anna.Id, " Anni ", "anna.jpg", photoConsent: true);
        Assert.Equal(("Anni", "anna.jpg"), (anna.Name, anna.Picture));
        Assert.Equal("member.consent", Assert.Throws<DomainException>(() => ev.UpdateMember(orange.Id, anna.Id, "Anni", "x.jpg", false)).Code);
        Assert.Equal("member.nameRequired", Assert.Throws<DomainException>(() => ev.UpdateMember(orange.Id, anna.Id, " ", null, false)).Code);
        Assert.Equal("member.consent", Assert.Throws<DomainException>(() => ev.AddMember(orange.Id, "Fanni", "f.jpg")).Code);
        Assert.Equal("member.nameRequired", Assert.Throws<DomainException>(() => ev.AddMember(orange.Id, "")).Code);

        ev.DeleteMember(orange.Id, orange.MemberNamed("Emese").Id);
        Assert.Equal(4, orange.Members.Count);
        Assert.Equal("member.notFound", Assert.Throws<DomainException>(() => ev.DeleteMember(orange.Id, Guid.NewGuid())).Code);

        ev.ApproveTeam(orange.Id, true);
        ev.ApproveTeam(blue.Id, true);
        ev.StartMatch(At(0));
        Assert.Equal("member.locked", Assert.Throws<DomainException>(() => ev.UpdateMember(orange.Id, anna.Id, "A", null, false)).Code);
        Assert.Equal("member.locked", Assert.Throws<DomainException>(() => ev.DeleteMember(orange.Id, anna.Id)).Code);

        // Later members join the end of the order, and can be switched off and on
        var fanni = ev.AddMember(orange.Id, "Fanni");
        Assert.Equal(fanni, orange.Members[^1]);
        ev.SetMemberActive(orange.Id, fanni.Id, false);
        Assert.False(fanni.IsActive);
        ev.SetMemberActive(orange.Id, fanni.Id, true);
        Assert.Equal(5, orange.ActiveMembers.Count());
    }

    [Fact]
    public void The_hot_seat_order_changes_only_between_matches()
    {
        var (ev, orange, _, _) = data.Started();
        var reversed = orange.Members.Select(m => m.Id).Reverse().ToList();
        Assert.Equal("member.orderLocked", Assert.Throws<DomainException>(() => ev.ReorderMembers(orange.Id, reversed, At(1))).Code);

        ev.EndMatch(EndReason.Referee, At(2));
        Assert.Equal("member.orderInvalid", Assert.Throws<DomainException>(() => ev.ReorderMembers(orange.Id, reversed.Take(3).ToList(), At(3))).Code);
        Assert.Equal("member.orderInvalid", Assert.Throws<DomainException>(() => ev.ReorderMembers(orange.Id, [.. reversed.Take(4), reversed[0]], At(3))).Code);
        Assert.Equal("member.orderInvalid", Assert.Throws<DomainException>(() => ev.ReorderMembers(orange.Id, [.. reversed.Take(4), Guid.NewGuid()], At(3))).Code);
        ev.ReorderMembers(orange.Id, reversed, At(3));
        Assert.Equal("Emese", orange.Members[0].Name);
    }

    [Fact]
    public void The_hot_seat_order_stays_locked_while_a_match_is_paused()
    {
        // Without hot seat a break pauses the match at once
        var (ev, orange, _, match) = data.Started(data.Platformer(hotSeat: false));
        ev.RequestBreak(TimeSpan.FromMinutes(5), At(1));
        Assert.Equal(MatchStatus.Paused, match.Status(At(2)));

        var reversed = orange.Members.Select(m => m.Id).Reverse().ToList();
        Assert.Equal("member.orderLocked", Assert.Throws<DomainException>(() => ev.ReorderMembers(orange.Id, reversed, At(2))).Code);
    }

    [Fact]
    public void Phases_follow_the_event()
    {
        var (ev, orange, blue) = data.Event();
        Assert.Equal(EventPhase.BeforeEvent, ev.Phase(At(0)));
        ev.ApproveTeam(orange.Id, true);
        ev.ApproveTeam(blue.Id, true);
        ev.StartMatch(At(0));
        Assert.Equal(EventPhase.MatchRunning, ev.Phase(At(1)));
        ev.EndMatch(EndReason.Referee, At(2));
        Assert.Equal(EventPhase.MatchEnded, ev.Phase(At(3)));
        ev.Certify(At(3));
        Assert.Equal(EventPhase.Break, ev.Phase(At(4)));
        ev.StartMatch(At(5));
        ev.RequestBreak(TimeSpan.FromMinutes(1), At(5, 30));
        Assert.Equal(EventPhase.MatchPaused, ev.Phase(At(6, 10)));
        ev.Advance(At(7));
        ev.EndMatch(EndReason.Referee, At(8));
        ev.Certify(At(9));
        Assert.Equal(EventPhase.AllPlayed, ev.Phase(At(10)));
        ev.Finish(At(11));
        Assert.Equal(EventPhase.Finished, ev.Phase(At(11)));
        ev.RevealWinner(At(12));
        Assert.Equal(EventPhase.Revealed, ev.Phase(At(12)));
    }

    [Fact]
    public void The_event_finishes_only_when_every_match_is_played()
    {
        var (ev, _, _, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(2));
        ev.Certify(At(3));
        Assert.Equal("event.matchesLeft", Assert.Throws<DomainException>(() => ev.Finish(At(4))).Code);
        Assert.Equal("event.notFinished", Assert.Throws<DomainException>(() => ev.RevealWinner(At(4))).Code);

        // Removing the last match lets the event finish, the running break ends
        ev.RemoveItem(ev.Matches.Last().Id);
        ev.Finish(At(5));
        Assert.Equal(At(5), ev.Agenda.OfType<BreakItem>().Single().EndedAt);
        Assert.False(ev.Advance(At(30)));

        Assert.Equal("event.finished", Assert.Throws<DomainException>(() => ev.Finish(At(6))).Code);
        Assert.Equal("event.finished", Assert.Throws<DomainException>(() => ev.AddMember(ev.Teams[0].Id, "Late")).Code);
        ev.RevealWinner(At(6));
        Assert.Equal("event.revealed", Assert.Throws<DomainException>(() => ev.RevealWinner(At(7))).Code);
    }

    [Fact]
    public void Results_count_certified_matches_and_share_equal_totals()
    {
        var (ev, orange, blue, first) = data.Started();
        ev.Add(orange, first.RuleNamed("Coins collected"), At(1), times: 5);
        ev.Add(blue, first.RuleNamed("Coins collected"), At(1), times: 3);
        Assert.Equal(50, Results.LiveTotals(ev)[orange.Id]);
        Assert.Equal(0, Results.Event(ev).Totals[orange.Id]);

        ev.EndMatch(EndReason.Referee, At(2));
        ev.Certify(At(3));
        ev.StartMatch(At(4));
        var second = ev.CurrentMatch!;
        ev.Add(blue, second.RuleNamed("Coins collected"), At(5), times: 2);
        ev.EndMatch(EndReason.Referee, At(6));
        ev.Certify(At(7));

        var result = Results.Event(ev);
        Assert.Equal(50, result.Totals[orange.Id]);
        Assert.Equal(50, result.Totals[blue.Id]);
        Assert.Equal(1, result.MatchesWon[orange.Id]);
        Assert.Equal(1, result.MatchesWon[blue.Id]);
        Assert.True(result.IsShared);
        Assert.Equal(2, result.Matches.Count);
        Assert.Equal([orange.Id], result.Matches[0].Winners);

        Assert.Empty(Results.Event(new GameEvent()).Winners);
    }

    [Fact]
    public void Commands_need_the_right_state()
    {
        var (ev, orange, _) = data.Event();
        var noMatch = new Action[]
        {
            () => ev.ChangeTime(TimeSpan.FromMinutes(5), At(0)),
            () => ev.RequestBreak(TimeSpan.FromMinutes(5), At(0)),
            () => ev.CancelBreak(At(0)),
            () => ev.AdjustBreak(TimeSpan.FromMinutes(1), At(0)),
            () => ev.EndMatch(EndReason.Referee, At(0)),
            () => ev.ResumeMatch(TimeSpan.Zero, At(0)),
            () => ev.AbandonMatch(At(0)),
            () => ev.Certify(At(0)),
            () => ev.DismissFinishPrompt(),
            () => ev.CancelReport(orange.Id, Guid.NewGuid(), At(0)),
            () => ev.DecideClaim(Guid.NewGuid(), true, At(0)),
            () => ev.Item(Guid.NewGuid())
        };
        Assert.All(noMatch, action => Assert.Throws<DomainException>(action));
    }

    [Fact]
    public void Match_commands_check_their_arguments()
    {
        var (ev, orange, _, match) = data.Started();
        var coins = match.RuleNamed("Coins collected");
        var summit = match.RuleNamed("Reach the summit");

        Assert.Equal("score.objective", Assert.Throws<DomainException>(() => ev.Add(orange, summit, At(1))).Code);
        Assert.Equal("score.objective", Assert.Throws<DomainException>(() => ev.RemoveScore(orange.Id, summit.Id, At(1))).Code);
        Assert.Equal("claim.notObjective", Assert.Throws<DomainException>(() => ev.Report(orange, coins, At(1))).Code);
        Assert.Equal("rule.notFound", Assert.Throws<DomainException>(() => ev.AddScore(ev.PhoneMatchId(), Guid.NewGuid(), orange.Id, Guid.NewGuid(), null, At(1))).Code);
        coins.IsActive = false;
        Assert.Equal("rule.notFound", Assert.Throws<DomainException>(() => ev.Add(orange, coins, At(1))).Code);
        coins.IsActive = true;

        Assert.Equal("break.notQueued", Assert.Throws<DomainException>(() => ev.CancelBreak(At(1))).Code);
        Assert.Equal("break.duration", Assert.Throws<DomainException>(() => ev.RequestBreak(TimeSpan.Zero, At(1))).Code);
        ev.RequestBreak(TimeSpan.FromMinutes(2), At(1, 10)); // queued until the round ends at 2:00
        Assert.Equal("break.exists", Assert.Throws<DomainException>(() => ev.RequestBreak(TimeSpan.FromMinutes(2), At(1, 20))).Code);
        Assert.Equal("break.notRunning", Assert.Throws<DomainException>(() => ev.AdjustBreak(TimeSpan.FromMinutes(1), At(1, 30))).Code);

        var claim = ev.Report(orange, summit, At(1, 40));
        Assert.False(ev.ReportObjective(ev.PhoneMatchId(), claim, orange.Id, summit.Id, At(1, 41)));
        Assert.Equal("claim.notDecided", Assert.Throws<DomainException>(() => ev.UndoDecision(claim)).Code);
        ev.DecideClaim(claim, true, At(1, 50));
        Assert.Equal("claim.decided", Assert.Throws<DomainException>(() => ev.DecideClaim(claim, false, At(1, 51))).Code);

        ev.EndMatch(EndReason.Referee, At(2));
        Assert.Equal("match.resumeTime", Assert.Throws<DomainException>(() => ev.ResumeMatch(TimeSpan.FromMinutes(-1), At(3))).Code);
        Assert.Equal("adjust.objective", Assert.Throws<DomainException>(() => ev.Certify(orange, summit, 1, At(3))).Code);

        // A zero adjustment is dropped
        ev.Certify(orange, coins, 0, At(3));
        Assert.Empty(match.State.Adjustments);
    }

    [Fact]
    public void The_event_runs_from_the_first_match_until_it_is_finished()
    {
        var (ev, _, _) = data.Event();
        Assert.False(ev.IsRunning);
        var (started, _, _, _) = data.Started();
        Assert.True(started.IsRunning);
        started.EndMatch(EndReason.Referee, At(1));
        started.Certify(At(2));
        started.RemoveItem(started.Matches.Last().Id);
        started.Finish(At(3));
        Assert.False(started.IsRunning);
    }

    [Fact]
    public void Nothing_can_be_scored_or_cancelled_without_a_report_or_a_running_match()
    {
        var (ev, orange, _) = data.Event();
        var coins = ev.Matches.First().RuleNamed("Coins collected");
        Assert.Equal("score.locked", Assert.Throws<DomainException>(() => ev.Add(orange, coins, At(0))).Code);

        var (started, startedOrange, _, match) = data.Started();
        var summit = match.RuleNamed("Reach the summit");
        Assert.Equal("claim.notPending", Assert.Throws<DomainException>(() => started.CancelReport(startedOrange.Id, summit.Id, At(1))).Code);
    }

    [Fact]
    public void A_deep_copy_keeps_every_detail()
    {
        var (ev, orange, _, match) = data.Started();
        ev.Add(orange, match.RuleNamed("Coins collected"), At(1));
        ev.RefereePinHash = "pin";
        ev.ArchivedAt = At(90);

        var copy = ev.DeepClone();
        Assert.NotSame(ev, copy);
        Assert.Equal(System.Text.Json.JsonSerializer.Serialize(ev), System.Text.Json.JsonSerializer.Serialize(copy));
        Assert.IsType<BreakItem>(copy.Agenda[1]);
        Assert.Equal(("pin", At(90)), (copy.RefereePinHash, copy.ArchivedAt));
    }

    [Fact]
    public void Archiving_a_finished_event_deletes_the_photos_and_keeps_the_rest()
    {
        var (ev, orange, _, match) = data.Started();
        var anna = orange.MemberNamed("Anna");
        anna.Picture = "photo.jpg";
        anna.PhotoConsent = true;
        ev.Add(orange, match.RuleNamed("Coins collected"), At(1));
        ev.EndMatch(EndReason.Referee, At(2));
        ev.Certify(At(3));
        ev.RemoveItem(ev.Matches.Last().Id);
        ev.Finish(At(20));

        ev.Archive(At(30));
        Assert.Equal(At(30), ev.ArchivedAt);
        Assert.Null(anna.Picture);
        Assert.Equal(("Anna", 10), (anna.Name, Results.Event(ev).Totals[orange.Id]));
        Assert.Equal("event.archived", Assert.Throws<DomainException>(() => ev.Archive(At(31))).Code);
        Assert.Equal("event.archived", Assert.Throws<DomainException>(() => ev.RevealWinner(At(32))).Code);
        Assert.Null(ev.WinnerRevealedAt);
    }

    [Fact]
    public void Members_take_the_id_the_phone_gave_them()
    {
        var (ev, orange, blue) = data.Event();
        var id = Guid.NewGuid();

        Assert.Equal(id, ev.AddMember(orange.Id, "Fanni", id: id).Id);
        // Ids are unique in the whole event
        Assert.Equal("member.idTaken", Assert.Throws<DomainException>(() => ev.AddMember(blue.Id, "Kata", id: id)).Code);
        Assert.Equal(4, blue.Members.Count);
    }

    [Fact]
    public void The_organizer_edits_the_details_and_the_planned_start_until_the_first_match()
    {
        var (ev, orange, blue) = data.Event();
        ev.UpdateDetails("  Winter games ", " Snow ", At(30));
        Assert.Equal(("Winter games", "Snow", At(30)), (ev.Name, ev.Description, ev.PlannedStart));
        Assert.Equal("event.nameRequired", Assert.Throws<DomainException>(() => ev.UpdateDetails(" ", "", At(30))).Code);

        ev.ApproveTeam(orange.Id, true);
        ev.ApproveTeam(blue.Id, true);
        ev.StartMatch(At(0));
        ev.UpdateDetails("Winter cup", "", At(30));
        Assert.Equal("Winter cup", ev.Name);
        Assert.Equal("event.started", Assert.Throws<DomainException>(() => ev.UpdateDetails("Winter cup", "", At(40))).Code);
        Assert.Equal(At(30), ev.PlannedStart);
    }

    [Fact]
    public void Events_are_removed_and_restored_but_not_while_running()
    {
        var (ev, _, _, _) = data.Started();
        Assert.Equal("event.running", Assert.Throws<DomainException>(ev.Remove).Code);
        Assert.True(ev.IsActive);

        ev.EndMatch(EndReason.Referee, At(1));
        ev.Certify(At(2));
        ev.RemoveItem(ev.Matches.Last().Id);
        ev.Finish(At(3));
        ev.Remove();
        Assert.False(ev.IsActive);
        ev.Restore();
        Assert.True(ev.IsActive);

        // Before the first match an event is not running either
        var (fresh, _, _) = data.Event();
        fresh.Remove();
        Assert.False(fresh.IsActive);
    }

    [Fact]
    public void A_running_event_cannot_be_archived()
    {
        var (ev, _, _, _) = data.Started();
        Assert.Equal("event.running", Assert.Throws<DomainException>(() => ev.Archive(At(1))).Code);
        Assert.Null(ev.ArchivedAt);
    }

    [Fact]
    public void An_event_archived_before_it_started_stays_as_it_is()
    {
        var (ev, orange, _) = data.Event();
        ev.Agenda.Insert(0, new BreakItem());
        ev.Archive(At(-5));

        Assert.False(ev.RegistrationOpen);
        Assert.Equal("registration.closed", Assert.Throws<DomainException>(() => ev.CreateTeam("Team Green", "#36D399", null)).Code);
        Assert.Equal("event.archived", Assert.Throws<DomainException>(() => ev.AddMember(orange.Id, "Late")).Code);
        Assert.Equal("event.archived", Assert.Throws<DomainException>(() => ev.ReorderMembers(orange.Id, [.. orange.Members.Select(m => m.Id).Reverse()], At(-4))).Code);
        Assert.Equal("event.archived", Assert.Throws<DomainException>(() => ev.StartMatch(At(0))).Code);
        // The leading break would start at the planned start
        Assert.False(ev.Advance(At(5)));
        Assert.Equal(EventPhase.BeforeEvent, ev.Phase(At(5)));
    }

    [Fact]
    public void Drawn_matches_are_won_by_nobody()
    {
        var (ev, orange, blue, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(1));
        ev.Certify(At(2));
        ev.StartMatch(At(12));
        ev.Add(orange, ev.CurrentMatch!.RuleNamed("Coins collected"), At(13));
        ev.EndMatch(EndReason.Referee, At(14));
        ev.Certify(At(15));

        var result = Results.Event(ev);
        Assert.True(result.Matches[0].IsDraw);
        Assert.Equal((1, 0), (result.MatchesWon[orange.Id], result.MatchesWon[blue.Id]));
    }
}
