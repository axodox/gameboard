using Gameboard.Domain.Events;
using Gameboard.Domain.Logic;
using static Gameboard.Domain.Tests.TestData;

namespace Gameboard.Domain.Tests;

/// <summary>Agenda flow (automatic breaks, scheduled starts), schedule estimates and agenda editing.</summary>
public sealed class AgendaTests
{
    private readonly TestData data = new();

    private static BreakItem FirstBreak(GameEvent ev) => ev.Agenda.OfType<BreakItem>().First();
    private static MatchItem SecondMatch(GameEvent ev) => ev.Matches.Skip(1).First();

    [Fact]
    public void The_break_starts_when_the_match_is_certified_and_ends_on_its_own()
    {
        var (ev, _, _, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(25));
        ev.Advance(At(27));
        Assert.Equal(EventPhase.MatchEnded, ev.Phase(At(27)));

        ev.Certify(At(28));
        Assert.Equal(At(28), FirstBreak(ev).StartedAt);
        Assert.Equal(EventPhase.Break, ev.Phase(At(30)));

        ev.Advance(At(40));
        Assert.Equal(At(38), FirstBreak(ev).EndedAt);
        Assert.Equal(EventPhase.WaitingForMatch, ev.Phase(At(40)));
    }

    [Fact]
    public void A_match_set_to_start_at_schedule_starts_when_the_break_ends()
    {
        var (ev, _, _, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(25));
        ev.Certify(At(25));
        ev.SetStartAtSchedule(true, At(26));
        Assert.Equal(At(35), ev.ScheduledStart(SecondMatch(ev)));

        ev.Advance(At(36));
        Assert.Equal(At(35), SecondMatch(ev).State.StartedAt);
        Assert.Equal(EventPhase.MatchRunning, ev.Phase(At(36)));
    }

    [Fact]
    public async Task A_match_started_at_schedule_ends_with_the_time_and_stays_ended()
    {
        var (ev, _, _, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(25));
        ev.Certify(At(25));
        ev.SetStartAtSchedule(true, At(26));
        var match = SecondMatch(ev);
        var end = At(35) + match.Game.MatchLength;

        // It used to be started again at its scheduled time once ended, over and over (guarded so a regression fails)
        await Task.Run(() => ev.Advance(end.AddMinutes(1))).WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal((At(35), end, EndReason.TimeUp), (match.State.StartedAt, match.State.EndedAt, match.State.EndReason));
        Assert.Equal(EventPhase.MatchEnded, ev.Phase(end.AddMinutes(1)));
    }

    [Fact]
    public void A_scheduled_start_which_has_passed_starts_the_match_now()
    {
        // The break after Match 1 ended at 35: the referee sets Match 2 to start at schedule at 41
        var (ev, _, _, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(25));
        ev.Certify(At(25));
        ev.Advance(At(40));
        ev.SetStartAtSchedule(true, At(41));
        Assert.Equal(At(41), SecondMatch(ev).State.StartedAt);
        Assert.Equal(SecondMatch(ev).Game.MatchLength, SecondMatch(ev).TimeLeft(At(41)));

        // The first match, after its planned start
        var (late, orange, blue) = data.Event();
        late.ApproveTeam(orange.Id, true);
        late.ApproveTeam(blue.Id, true);
        late.SetStartAtSchedule(true, At(5));
        Assert.Equal(At(5), late.CurrentMatch!.State.StartedAt);
    }

    [Fact]
    public void Extending_the_break_moves_the_scheduled_start()
    {
        var (ev, _, _, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(25));
        ev.Certify(At(25));
        ev.SetStartAtSchedule(true, At(26));
        ev.AdjustBreak(TimeSpan.FromMinutes(5), At(27));

        ev.Advance(At(37));
        Assert.False(SecondMatch(ev).IsStarted);
        ev.Advance(At(41));
        Assert.Equal(At(40), SecondMatch(ev).State.StartedAt);

        // The break cannot be shortened into the past
        var (other, _, _, _) = data.Started();
        other.EndMatch(EndReason.Referee, At(25));
        other.Certify(At(25));
        other.AdjustBreak(TimeSpan.FromMinutes(-20), At(30));
        Assert.Equal(At(30), FirstBreak(other).EndedAt);
    }

    [Fact]
    public void Start_now_during_a_break_ends_the_break()
    {
        var (ev, _, _, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(25));
        ev.Certify(At(25));
        ev.StartMatch(At(28));

        Assert.Equal(At(28), FirstBreak(ev).EndedAt);
        Assert.Equal(At(28), SecondMatch(ev).State.StartedAt);
    }

    [Fact]
    public void The_first_match_can_start_at_the_planned_time()
    {
        var (ev, orange, blue) = data.Event();
        Assert.Equal("teams.notApproved", Assert.Throws<DomainException>(() => ev.SetStartAtSchedule(true, At(-10))).Code);
        ev.ApproveTeam(orange.Id, true);
        ev.ApproveTeam(blue.Id, true);
        ev.SetStartAtSchedule(true, At(-10));

        ev.Advance(At(-1));
        Assert.Equal(EventPhase.BeforeEvent, ev.Phase(At(-1)));
        ev.Advance(At(0, 5));
        Assert.Equal(T0, ev.CurrentMatch!.State.StartedAt);

        // Turning the schedule off before it fires keeps the match waiting
        var (late, lateOrange, lateBlue) = data.Event();
        late.ApproveTeam(lateOrange.Id, true);
        late.ApproveTeam(lateBlue.Id, true);
        late.SetStartAtSchedule(true, At(-10));
        late.SetStartAtSchedule(false, At(-5));
        late.Advance(At(1));
        Assert.Null(late.CurrentMatch);
    }

    [Fact]
    public void Nothing_to_start_while_a_match_runs_or_when_all_are_played()
    {
        var (ev, _, _, _) = data.Started();
        Assert.Equal("match.noneToStart", Assert.Throws<DomainException>(() => ev.StartMatch(At(1))).Code);
        Assert.Null(ev.NextMatch);

        PlayRest(ev, At(25));
        Assert.Equal(EventPhase.AllPlayed, ev.Phase(At(80)));
        Assert.Throws<DomainException>(() => ev.StartMatch(At(80)));
        Assert.Throws<DomainException>(() => ev.SetStartAtSchedule(true, At(80)));
    }

    [Fact]
    public void Schedule_shows_actual_times_and_shifts_the_estimates()
    {
        var (ev, _, _, _) = data.Started();
        ev.ChangeTime(TimeSpan.FromMinutes(5), At(10));

        var running = Schedule.Compute(ev, At(12));
        Assert.Equal(ItemStatus.Running, running[0].Status);
        Assert.Equal(At(30), running[0].End);
        Assert.Equal((ItemStatus.Next, At(30), At(40)), (running[1].Status, running[1].Start, running[1].End));
        Assert.Equal((ItemStatus.Upcoming, At(40), At(65)), (running[2].Status, running[2].Start, running[2].End));
        Assert.Equal(At(65), Schedule.EstimatedEnd(ev, At(12)));

        // Ended and waiting for certification: the break waits too
        ev.EndMatch(EndReason.Referee, At(28));
        var ended = Schedule.Compute(ev, At(33));
        Assert.Equal(ItemStatus.Ended, ended[0].Status);
        Assert.Equal(At(33), ended[1].Start);

        ev.Certify(At(34));
        var inBreak = Schedule.Compute(ev, At(35));
        Assert.Equal((ItemStatus.Done, At(28)), (inBreak[0].Status, inBreak[0].End));
        Assert.Equal((ItemStatus.Running, At(44)), (inBreak[1].Status, inBreak[1].End));

        // Running late: the next match is estimated from now
        ev.Advance(At(50));
        var late = Schedule.Compute(ev, At(50));
        Assert.Equal(ItemStatus.Done, late[1].Status);
        Assert.Equal((ItemStatus.Next, At(50)), (late[2].Status, late[2].Start));
    }

    [Fact]
    public void Schedule_lists_excluded_items_without_moving_the_estimates()
    {
        var (ev, _, _, first) = data.Started();
        ev.EndMatch(EndReason.Referee, At(5));
        ev.AbandonMatch(At(6));
        ev.StartMatch(At(7));
        ev.SetMatchIncluded(first.Id, false);

        var items = Schedule.Compute(ev, At(8));
        Assert.Equal(ItemStatus.Excluded, items[0].Status);
        Assert.Equal((ItemStatus.Done, At(7)), (items[1].Status, items[1].End));
        Assert.Equal(ItemStatus.Running, items[2].Status);
        Assert.Equal(3, items.Count);

        // Not started items of an empty agenda end the event at the planned start
        Assert.Equal(T0, Schedule.EstimatedEnd(new GameEvent { PlannedStart = T0 }, At(0)));
    }

    [Fact]
    public void A_leading_break_starts_at_the_planned_time()
    {
        var template = data.Template();
        template.Agenda.Insert(0, new Templates.TemplateItem { BreakDuration = TimeSpan.FromMinutes(5) });
        var ev = template.StartEvent(At(-60), T0);

        ev.Advance(At(-1));
        Assert.Equal(EventPhase.BeforeEvent, ev.Phase(At(-1)));
        ev.Advance(At(1));
        Assert.Equal(T0, FirstBreak(ev).StartedAt);
        Assert.Equal(EventPhase.Break, ev.Phase(At(1)));
    }

    [Fact]
    public void Upcoming_items_can_be_reordered_removed_and_changed()
    {
        var (ev, _, _, _) = data.Started();
        var breakItem = FirstBreak(ev);
        var second = SecondMatch(ev);

        ev.MoveItem(second.Id, 1);
        Assert.Equal(second, ev.Agenda[1]);
        Assert.Equal("agenda.moveInvalid", Assert.Throws<DomainException>(() => ev.MoveItem(second.Id, 0)).Code);
        Assert.Equal("agenda.started", Assert.Throws<DomainException>(() => ev.MoveItem(ev.Agenda[0].Id, 2)).Code);

        ev.SetBreakDuration(breakItem.Id, TimeSpan.FromMinutes(15));
        Assert.Equal(TimeSpan.FromMinutes(15), breakItem.Duration);
        Assert.Equal("agenda.notBreak", Assert.Throws<DomainException>(() => ev.SetBreakDuration(second.Id, TimeSpan.FromMinutes(5))).Code);
        Assert.Equal("break.duration", Assert.Throws<DomainException>(() => ev.SetBreakDuration(breakItem.Id, TimeSpan.Zero)).Code);

        ev.RemoveItem(breakItem.Id);
        Assert.Equal(2, ev.Agenda.Count);
        Assert.Equal("agenda.notFound", Assert.Throws<DomainException>(() => ev.RemoveItem(breakItem.Id)).Code);
    }

    [Fact]
    public void Matches_and_breaks_can_be_added_and_upcoming_rules_tuned()
    {
        var (ev, _, _, _) = data.Started();
        var added = ev.AddMatch(data.Platformer(minutes: 10));
        var addedBreak = ev.AddBreak(TimeSpan.FromMinutes(5));
        Assert.Equal([added, addedBreak], ev.Agenda.TakeLast(2).ToList<AgendaItem>());

        var tuned = data.Platformer(minutes: 12);
        ev.UpdateMatchGame(added.Id, tuned);
        Assert.Equal(TimeSpan.FromMinutes(12), added.Game.MatchLength);
        Assert.NotSame(tuned, added.Game);
        Assert.Equal("agenda.notMatch", Assert.Throws<DomainException>(() => ev.UpdateMatchGame(addedBreak.Id, tuned)).Code);
        Assert.Throws<DomainException>(() => ev.AddBreak(TimeSpan.Zero));

        // Rules of the match's copy are switched off, never deleted
        var withoutRule = added.Game.Clone();
        withoutRule.Rules.RemoveAt(0);
        Assert.Equal("rule.deleted", Assert.Throws<DomainException>(() => ev.UpdateMatchGame(added.Id, withoutRule)).Code);
    }

    [Fact]
    public void New_items_take_the_id_the_draft_gave_them()
    {
        var (ev, orange, _, first) = data.Started();
        var matchId = Guid.NewGuid();
        var breakId = Guid.NewGuid();
        var replayId = Guid.NewGuid();

        Assert.Equal(matchId, ev.AddMatch(data.Platformer(), matchId).Id);
        Assert.Equal(breakId, ev.AddBreak(TimeSpan.FromMinutes(5), breakId).Id);
        Assert.Equal("agenda.idTaken", Assert.Throws<DomainException>(() => ev.AddBreak(TimeSpan.FromMinutes(5), matchId)).Code);
        Assert.Equal("agenda.idTaken", Assert.Throws<DomainException>(() => ev.AddMatch(data.Platformer(), breakId)).Code);

        ev.EndMatch(EndReason.Referee, At(5));
        ev.Certify(At(6));
        Assert.Equal("agenda.idTaken", Assert.Throws<DomainException>(() => ev.ReplayMatch(first.Id, matchId)).Code);
        Assert.True(first.IsActive); // a rejected replay changes nothing
        Assert.Equal(replayId, ev.ReplayMatch(first.Id, replayId).Id);
    }

    [Fact]
    public void Played_matches_can_be_excluded_restored_and_replayed()
    {
        var (ev, orange, _, first) = data.Started();
        ev.Add(orange, first.RuleNamed("Coins collected"), At(1), times: 3);
        ev.EndMatch(EndReason.Referee, At(5));
        Assert.Equal("agenda.notPlayed", Assert.Throws<DomainException>(() => ev.SetMatchIncluded(first.Id, false)).Code);
        ev.Certify(At(6));

        ev.SetMatchIncluded(first.Id, false);
        Assert.Equal(0, Results.Event(ev).Totals[orange.Id]);
        ev.SetMatchIncluded(first.Id, true);
        Assert.Equal(30, Results.Event(ev).Totals[orange.Id]);

        var replay = ev.ReplayMatch(first.Id);
        Assert.False(first.IsActive);
        Assert.Equal(first.Id, replay.ReplayOfId);
        Assert.Equal(replay, ev.Agenda[2]); // after the running break
        Assert.Equal("agenda.notPlayed", Assert.Throws<DomainException>(() => ev.ReplayMatch(replay.Id)).Code);
    }

    /// <summary>Certifies the current match, then plays and certifies the second one.</summary>
    private static void PlayRest(GameEvent ev, DateTimeOffset at)
    {
        ev.EndMatch(EndReason.Referee, at);
        ev.Certify(at);
        ev.StartMatch(at.AddMinutes(10));
        ev.EndMatch(EndReason.Referee, at.AddMinutes(35));
        ev.Certify(at.AddMinutes(36));
    }

    [Fact]
    public void Schedule_shows_abandoned_matches_and_never_estimates_into_the_past()
    {
        var (ev, _, _, _) = data.Started();
        // The time is up but the ticker has not stopped the match yet
        Assert.Equal((ItemStatus.Running, At(26)), (Schedule.Compute(ev, At(26))[0].Status, Schedule.Compute(ev, At(26))[0].End));

        ev.EndMatch(EndReason.Referee, At(5));
        ev.AbandonMatch(At(6));
        var items = Schedule.Compute(ev, At(7));
        Assert.Equal((ItemStatus.Abandoned, At(5)), (items[0].Status, items[0].End));
        Assert.Equal((ItemStatus.Running, At(6)), (items[1].Status, items[1].Start));
    }

    [Fact]
    public void A_scheduled_start_after_a_leading_break_follows_the_break()
    {
        var template = data.Template();
        template.Agenda.Insert(0, new Templates.TemplateItem { BreakDuration = TimeSpan.FromMinutes(5) });
        var ev = template.StartEvent(At(-60), T0);
        var first = ev.Matches.First();

        // Not known until the break starts
        Assert.Null(FirstBreak(ev).EndsAt);
        Assert.Null(ev.ScheduledStart(first));

        ev.Advance(At(1));
        Assert.Equal(At(5), ev.ScheduledStart(first));
        ev.Advance(At(6));
        Assert.Equal(At(5), ev.ScheduledStart(first));
        Assert.Equal(EventPhase.BeforeEvent, ev.Phase(At(6)));
    }

    [Fact]
    public void Starting_early_skips_the_leading_break()
    {
        var template = data.Template();
        template.Agenda.Insert(0, new Templates.TemplateItem { BreakDuration = TimeSpan.FromMinutes(5) });
        var ev = template.StartEvent(At(-60), T0);
        foreach (var (name, color) in new[] { ("Orange", "#FF8A3D"), ("Blue", "#3DA5FF") })
        {
            var team = ev.CreateTeam(name, color, null);
            ev.AddMember(team.Id, "Anna");
            ev.ApproveTeam(team.Id, true);
        }

        ev.StartMatch(At(-5));
        Assert.Equal((At(-5), At(-5)), (FirstBreak(ev).StartedAt, FirstBreak(ev).EndedAt));
        Assert.Equal(EventPhase.MatchRunning, ev.Phase(At(-4)));
    }

    [Fact]
    public void Only_played_matches_can_be_excluded_or_replayed()
    {
        var (ev, _, _, _) = data.Started();
        var breakId = FirstBreak(ev).Id;
        Assert.Equal("agenda.notPlayed", Assert.Throws<DomainException>(() => ev.SetMatchIncluded(breakId, false)).Code);
        Assert.Equal("agenda.notPlayed", Assert.Throws<DomainException>(() => ev.ReplayMatch(breakId)).Code);
    }

    [Fact]
    public void Excluded_matches_are_skipped_when_looking_for_the_next_match()
    {
        var (ev, _, _, first) = data.Started();
        ev.EndMatch(EndReason.Referee, At(5));
        ev.Certify(At(5));
        ev.SetMatchIncluded(first.Id, false);

        Assert.Equal(SecondMatch(ev), ev.NextMatch);
        Assert.Equal(FirstBreak(ev), ev.CurrentItem);
    }

    [Fact]
    public void Finishing_ends_the_running_break_only()
    {
        var (ev, _, _, _) = data.Started();
        var trailing = ev.AddBreak(TimeSpan.FromMinutes(15));
        var last = ev.AddBreak(TimeSpan.FromMinutes(5));
        PlayRest(ev, At(25));
        Assert.Equal(At(61), trailing.StartedAt);

        ev.Finish(At(70));
        Assert.Equal(At(35), FirstBreak(ev).EndedAt);
        Assert.Equal(At(70), trailing.EndedAt);
        Assert.False(last.IsStarted);
    }

    [Fact]
    public void A_break_after_an_abandoned_last_match_does_not_hold_up_the_finish()
    {
        var (ev, _, _, _) = data.Started();
        ev.RemoveItem(SecondMatch(ev).Id);
        ev.EndMatch(EndReason.Referee, At(20));
        ev.AbandonMatch(At(21));

        // The break after the last match starts at once; no match comes after it
        Assert.Equal(At(21), FirstBreak(ev).StartedAt);
        Assert.Equal(EventPhase.Break, ev.Phase(At(22)));
        Assert.Null(ev.NextMatch);

        ev.Finish(At(22));
        Assert.Equal(At(22), FirstBreak(ev).EndedAt);
        Assert.Equal(EventPhase.Finished, ev.Phase(At(22)));
    }

    [Fact]
    public void A_match_right_after_another_is_scheduled_for_its_certification()
    {
        var (ev, _, _, _) = data.Started();
        ev.RemoveItem(FirstBreak(ev).Id);
        var second = SecondMatch(ev);
        Assert.Null(ev.ScheduledStart(second));

        ev.EndMatch(EndReason.Referee, At(25));
        ev.Certify(At(27));
        Assert.Equal(At(27), ev.ScheduledStart(second));
    }
}
