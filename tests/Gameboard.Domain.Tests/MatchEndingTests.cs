using Gameboard.Domain.Events;
using Gameboard.Domain.Logic;
using static Gameboard.Domain.Tests.TestData;

namespace Gameboard.Domain.Tests;

public sealed class MatchEndingTests
{
    private readonly TestData data = new();

    [Fact]
    public void Time_up_ends_the_match_at_the_exact_moment()
    {
        var (ev, orange, _, match) = data.Started();
        ev.Add(orange, match.RuleNamed("Coins collected"), At(1));

        Assert.True(ev.Advance(At(25, 3)));
        Assert.Equal(At(25), match.State.EndedAt);
        Assert.Equal(EndReason.TimeUp, match.State.EndReason);
        Assert.False(ev.IsTiePending(match));
        Assert.Equal(EventPhase.MatchEnded, ev.Phase(At(26)));
    }

    [Fact]
    public void A_tie_at_time_up_waits_for_overtime_or_the_draw()
    {
        var (ev, orange, blue, match) = data.Started();
        ev.Add(orange, match.RuleNamed("Coins collected"), At(1));
        ev.Add(blue, match.RuleNamed("Coins collected"), At(2));
        ev.Advance(At(25));

        Assert.True(ev.IsTiePending(match));

        // Overtime: the clock and team scoring resume
        ev.ResumeMatch(TimeSpan.FromMinutes(2), At(26));
        Assert.False(ev.IsTiePending(match));
        Assert.True(match.State.Extensions.Single().IsOvertime);
        Assert.Equal(TimeSpan.FromMinutes(2), match.TimeLeft(At(26)));
        ev.Add(orange, match.RuleNamed("Coins collected"), At(27));

        ev.Advance(At(28));
        Assert.Equal(At(28), match.State.EndedAt);
        Assert.False(ev.IsTiePending(match));
    }

    [Fact]
    public void A_certified_tie_is_a_draw()
    {
        var (ev, _, _, match) = data.Started();
        ev.Advance(At(25));
        ev.Certify(At(26));

        Assert.True(Results.Match(ev, match).IsDraw);
    }

    [Fact]
    public void Resuming_after_time_up_needs_more_time()
    {
        var (ev, orange, _, match) = data.Started();
        ev.Add(orange, match.RuleNamed("Coins collected"), At(1));
        ev.Advance(At(25));

        Assert.Equal("match.resumeNeedsTime", Assert.Throws<DomainException>(() => ev.ResumeMatch(TimeSpan.Zero, At(26))).Code);
        ev.ResumeMatch(TimeSpan.FromMinutes(5), At(26));
        Assert.False(match.State.Extensions.Single().IsOvertime);
    }

    [Fact]
    public void All_teams_finished_prompts_the_referee_until_dismissed()
    {
        var (ev, orange, blue, match) = data.Started();
        var finish = match.RuleNamed("Finish the level");
        ev.DecideClaim(ev.Report(orange, finish, At(20)), approve: true, At(20, 30));
        Assert.False(ev.IsFinishPromptShown(At(21)));

        var blueClaim = ev.Report(blue, finish, At(22));
        ev.DecideClaim(blueClaim, approve: true, At(22, 30));
        Assert.True(ev.IsFinishPromptShown(At(23)));

        ev.DismissFinishPrompt();
        Assert.False(ev.IsFinishPromptShown(At(23)));

        // The match does not end on its own
        ev.Advance(At(24));
        Assert.Equal(MatchStatus.Running, match.Status(At(24)));

        ev.EndMatch(EndReason.AllFinished, At(24));
        Assert.Equal(EndReason.AllFinished, match.State.EndReason);
    }

    [Fact]
    public void An_ended_match_can_be_abandoned_and_counts_for_nobody()
    {
        var (ev, orange, _, match) = data.Started();
        ev.Add(orange, match.RuleNamed("Coins collected"), At(1), times: 5);
        Assert.Equal("match.notEnded", Assert.Throws<DomainException>(() => ev.AbandonMatch(At(2))).Code);

        ev.EndMatch(EndReason.Referee, At(3));
        ev.AbandonMatch(At(4));

        Assert.Equal(MatchStatus.Abandoned, match.Status(At(4)));
        Assert.Equal(0, Results.Event(ev).Totals[orange.Id]);
        // The next break starts right away
        Assert.Equal(EventPhase.Break, ev.Phase(At(4)));
    }

    [Fact]
    public void A_certified_match_cannot_be_resumed()
    {
        var (ev, _, _, _) = data.Started();
        ev.EndMatch(EndReason.Referee, At(3));
        ev.Certify(At(4));

        Assert.Throws<DomainException>(() => ev.ResumeMatch(TimeSpan.Zero, At(5)));
    }

    [Fact]
    public void The_finish_prompt_shows_during_a_break_too()
    {
        var (ev, orange, blue, match) = data.Started(data.Platformer(hotSeat: false));
        var finish = match.RuleNamed("Finish the level");
        ev.DecideClaim(ev.Report(orange, finish, At(1)), approve: true, At(1));
        ev.DecideClaim(ev.Report(blue, finish, At(2)), approve: true, At(2));
        ev.RequestBreak(TimeSpan.FromMinutes(5), At(3));

        Assert.Equal(MatchStatus.Paused, match.Status(At(4)));
        Assert.True(ev.IsFinishPromptShown(At(4)));
    }

    [Fact]
    public void Only_an_ended_match_can_be_resumed_or_certified()
    {
        var (ev, _, _, _) = data.Started();
        Assert.Equal("match.notEnded", Assert.Throws<DomainException>(() => ev.ResumeMatch(TimeSpan.Zero, At(1))).Code);
        Assert.Equal("match.notEnded", Assert.Throws<DomainException>(() => ev.Certify(At(1))).Code);
    }

    [Fact]
    public void A_single_team_is_never_tied()
    {
        var (ev, _, blue) = data.Event();
        ev.RemoveTeam(blue.Id);
        Assert.False(ev.IsTied(ev.Matches.First()));
    }

    [Fact]
    public void The_finish_prompt_hides_once_the_match_ended()
    {
        var (ev, orange, blue, match) = data.Started();
        var finish = match.RuleNamed("Finish the level");
        ev.DecideClaim(ev.Report(orange, finish, At(1)), approve: true, At(1));
        ev.DecideClaim(ev.Report(blue, finish, At(2)), approve: true, At(2));
        ev.EndMatch(EndReason.AllFinished, At(3));

        Assert.False(ev.IsFinishPromptShown(At(4)));
    }
}
