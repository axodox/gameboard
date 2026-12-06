using Gameboard.Domain.Events;
using Gameboard.Domain.Logic;
using static Gameboard.Domain.Tests.TestData;

namespace Gameboard.Domain.Tests;

public sealed class MatchClockTests
{
    private readonly TestData data = new();

    [Fact]
    public void Time_left_counts_down_from_the_match_length()
    {
        var (_, _, _, match) = data.Started();

        Assert.Equal(TimeSpan.FromMinutes(25), match.TimeLeft(At(0)));
        Assert.Equal(TimeSpan.FromMinutes(12) + TimeSpan.FromSeconds(13), match.TimeLeft(At(12, 47)));
        Assert.Equal(At(25), match.EstimatedEnd());
    }

    [Fact]
    public void Extensions_move_the_end_and_shortening_cannot_go_below_zero()
    {
        var (ev, _, _, match) = data.Started();
        ev.ChangeTime(TimeSpan.FromMinutes(5), At(10));
        Assert.Equal(At(30), match.EstimatedEnd());

        ev.ChangeTime(TimeSpan.FromMinutes(-15), At(20));
        Assert.Equal(TimeSpan.Zero, match.TimeLeft(At(20)));
        Assert.Equal(EndReason.TimeUp, match.State.EndReason);
        Assert.Equal(At(20), match.State.EndedAt);
    }

    [Fact]
    public void A_break_during_the_match_pauses_the_match_time()
    {
        var (ev, _, _, match) = data.Started(data.Platformer(hotSeat: false));
        ev.RequestBreak(TimeSpan.FromMinutes(10), At(5));

        Assert.Equal(MatchStatus.Paused, match.Status(At(6)));
        Assert.Equal(TimeSpan.FromMinutes(20), match.TimeLeft(At(14)));
        Assert.Equal(At(35), match.EstimatedEnd());
        Assert.Equal(MatchStatus.Running, match.Status(At(15)));
    }

    [Fact]
    public void Hot_seat_breaks_wait_for_the_end_of_the_round_and_can_be_cancelled()
    {
        var (ev, _, _, match) = data.Started();
        var pause = ev.RequestBreak(TimeSpan.FromMinutes(5), At(3, 18));

        Assert.Equal(At(4), pause.StartAt);
        Assert.Equal(MatchStatus.Running, match.Status(At(3, 30)));
        ev.CancelBreak(At(3, 40));
        Assert.Empty(match.State.Pauses);
    }

    [Fact]
    public void The_running_break_can_be_lengthened_or_shortened()
    {
        var (ev, _, _, match) = data.Started(data.Platformer(hotSeat: false));
        ev.RequestBreak(TimeSpan.FromMinutes(10), At(5));
        ev.AdjustBreak(TimeSpan.FromMinutes(5), At(6));
        Assert.Equal(At(20), match.State.Pauses[0].EndAt);

        ev.AdjustBreak(TimeSpan.FromMinutes(-30), At(7));
        Assert.Equal(At(7), match.State.Pauses[0].EndAt);
        Assert.Equal(MatchStatus.Running, match.Status(At(7)));
    }

    [Fact]
    public void A_change_of_time_is_at_most_an_hour()
    {
        var (ev, _, _, match) = data.Started(data.Platformer(hotSeat: false));
        var tooMuch = TimeSpan.FromHours(1).Add(TimeSpan.FromSeconds(1));
        Assert.Equal("time.tooMuch", Assert.Throws<DomainException>(() => ev.ChangeTime(tooMuch, At(1))).Code);
        Assert.Equal("time.tooMuch", Assert.Throws<DomainException>(() => ev.ChangeTime(-tooMuch, At(1))).Code);
        ev.ChangeTime(TimeSpan.FromHours(1), At(1));
        Assert.Equal(TimeSpan.FromMinutes(25 + 60), match.TotalLength());

        ev.RequestBreak(TimeSpan.FromMinutes(10), At(5));
        Assert.Equal("time.tooMuch", Assert.Throws<DomainException>(() => ev.AdjustBreak(tooMuch, At(6))).Code);
        ev.AdjustBreak(TimeSpan.FromHours(-1), At(6));
        Assert.Equal("break.tooLong", Assert.Throws<DomainException>(() => ev.RequestBreak(TimeSpan.FromHours(5), At(7))).Code);

        ev.EndMatch(EndReason.Referee, At(8));
        Assert.Equal("time.tooMuch", Assert.Throws<DomainException>(() => ev.ResumeMatch(tooMuch, At(9))).Code);
        ev.ResumeMatch(TimeSpan.FromMinutes(5), At(9));
    }

    [Fact]
    public void Ending_stops_the_clock_and_resuming_continues_from_there()
    {
        var (ev, _, _, match) = data.Started();
        ev.EndMatch(EndReason.Referee, At(12, 47));
        Assert.Equal(MatchStatus.Ended, match.Status(At(15)));
        Assert.Equal(TimeSpan.FromMinutes(12) + TimeSpan.FromSeconds(13), match.TimeLeft(At(15)));

        ev.ResumeMatch(TimeSpan.Zero, At(16, 47));
        Assert.Equal(MatchStatus.Running, match.Status(At(17)));
        Assert.Equal(TimeSpan.FromMinutes(12) + TimeSpan.FromSeconds(13), match.TimeLeft(At(16, 47)));
        Assert.Equal(At(29), match.EstimatedEnd());
    }

    [Fact]
    public void Ending_during_a_break_ends_the_break_too()
    {
        var (ev, _, _, match) = data.Started(data.Platformer(hotSeat: false));
        ev.RequestBreak(TimeSpan.FromMinutes(10), At(5));
        ev.EndMatch(EndReason.Referee, At(8));

        Assert.Equal(At(8), match.State.Pauses[0].EndAt);
        Assert.Equal(TimeSpan.FromMinutes(20), match.TimeLeft(At(20)));
    }

    [Fact]
    public void Wall_time_mapping_skips_breaks_and_stops()
    {
        var (ev, _, _, match) = data.Started(data.Platformer(hotSeat: false));
        ev.RequestBreak(TimeSpan.FromMinutes(10), At(5));
        ev.Advance(At(16));
        ev.EndMatch(EndReason.Referee, At(20));
        ev.ResumeMatch(TimeSpan.Zero, At(22));

        // 5 min before the break, 5 more until the end at 20, then resumed at 22
        Assert.Equal(At(5), match.WallTimeAt(TimeSpan.FromMinutes(5)));
        Assert.Equal(At(16), match.WallTimeAt(TimeSpan.FromMinutes(6)));
        Assert.Equal(At(23), match.WallTimeAt(TimeSpan.FromMinutes(11)));
    }

    [Fact]
    public void A_match_which_has_not_started_has_no_match_time()
    {
        var (ev, _, _) = data.Event();
        var match = ev.Matches.First();
        Assert.Equal(TimeSpan.Zero, match.Elapsed(At(5)));
        Assert.Null(match.WallTimeAt(TimeSpan.FromMinutes(1)));

        var (_, _, _, started) = data.Started();
        Assert.Equal(TimeSpan.Zero, started.Elapsed(At(-1)));
    }

    [Fact]
    public void Time_left_never_goes_below_zero_before_the_match_is_stopped()
    {
        var (_, _, _, match) = data.Started();
        Assert.Equal(TimeSpan.Zero, match.TimeLeft(At(30)));
    }

    [Fact]
    public void An_ended_match_ends_at_its_end_time()
    {
        var (ev, _, _, match) = data.Started();
        ev.EndMatch(EndReason.Referee, At(10));
        Assert.Equal(At(10), match.EstimatedEnd());
        Assert.Equal(At(5), match.WallTimeAt(TimeSpan.FromMinutes(5)));
        Assert.Null(match.WallTimeAt(TimeSpan.FromMinutes(11)));
    }

    [Fact]
    public void A_hot_seat_break_waits_at_most_until_the_shortened_end()
    {
        var (ev, _, _, match) = data.Started(data.Platformer(minutes: 3));
        ev.ChangeTime(TimeSpan.FromSeconds(-30), At(0, 10));
        var pause = ev.RequestBreak(TimeSpan.FromMinutes(5), At(2, 10));
        Assert.Equal(At(2, 30), pause.StartAt);

        // The time runs out first: the break is dropped
        ev.Advance(At(3));
        Assert.Equal(At(2, 30), match.State.EndedAt);
        Assert.Empty(match.State.Pauses);
    }

    [Fact]
    public void Removing_all_the_time_at_the_start_ends_the_match_at_once()
    {
        var (ev, _, _, match) = data.Started();
        ev.ChangeTime(TimeSpan.FromMinutes(-30), At(0));

        Assert.Equal(T0, match.State.EndedAt);
        Assert.Equal(0, match.State.Rotations);
        Assert.Equal("match.notRunning", Assert.Throws<DomainException>(() => ev.ChangeTime(TimeSpan.FromMinutes(1), At(1))).Code);
    }
}
