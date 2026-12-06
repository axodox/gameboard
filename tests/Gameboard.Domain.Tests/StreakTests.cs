using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Logic;
using static Gameboard.Domain.Tests.TestData;

namespace Gameboard.Domain.Tests;

/// <summary>Streaks are worked out from the score log: the teams do not report them.</summary>
public sealed class StreakTests
{
    private readonly TestData data = new();

    // A shooter: kills, with a double, triple and quad kill (each within 10 s), and coins with their own combo
    private readonly ScoringRule kill = new() { Name = "Kill", Type = RuleType.Positive, Points = 10, IsPerMember = true };
    private readonly ScoringRule coin = new() { Name = "Coin", Type = RuleType.Positive, Points = 1 };
    private readonly ScoringRule falls = new() { Name = "Fall", Type = RuleType.Negative, Points = -5 };
    private readonly ScoringRule @double;
    private readonly ScoringRule triple;
    private readonly ScoringRule quad;
    private readonly ScoringRule coinCombo;

    public StreakTests()
    {
        @double = Streak("Double kill", 2, 10, 20);
        triple = Streak("Triple kill", 3, 10, 40);
        quad = Streak("Quad kill", 4, 10, 80);
        coinCombo = Streak("Coin combo", 3, 5, 15, coin);
    }

    private ScoringRule Streak(string name, int count, int seconds, int points, ScoringRule? action = null) => new()
    {
        Name = name, Type = RuleType.Streak, Points = points, Streak = new StreakDefinition((action ?? kill).Id, count, seconds)
    };

    // Free play: the phone picks who scored
    private Game Shooter(params ScoringRule[] extra) => new()
    {
        Name = "Shooter",
        MatchLength = TimeSpan.FromMinutes(20),
        Rules = [kill.Clone(), @double.Clone(), triple.Clone(), quad.Clone(), coin.Clone(), coinCombo.Clone(), falls.Clone(), .. extra]
    };

    private (GameEvent Event, Team Orange, Team Blue, MatchItem Match) Started(Game? game = null) => data.Started(game ?? Shooter());

    private static DateTimeOffset Second(double seconds) => T0.AddSeconds(seconds);

    /// <summary>Kills at the given match seconds (the match runs without breaks, so match time is wall time).</summary>
    private static void Kills(GameEvent ev, Team team, params double[] seconds)
    {
        foreach (var second in seconds) ev.Add(team, ev.CurrentMatch!.RuleNamed("Kill"), Second(second));
    }

    /// <summary>The team's streaks by rule name, in the order they formed.</summary>
    private static string[] Names(MatchItem match, Team team) => match.Streaks(team.Id).Select(s => s.Rule.Name).ToArray();

    private static int Count(MatchItem match, Team team, string rule) =>
        match.Score(team.Id).Rules.Single(r => r.Rule.Name == rule).Counted;

    [Fact]
    public void Four_kills_within_the_window_make_one_quad_kill()
    {
        var (ev, orange, _, match) = Started();
        Kills(ev, orange, 0, 1, 2, 3);

        Assert.Equal(["Quad kill"], Names(match, orange));
        Assert.Equal(1, Count(match, orange, "Quad kill"));
        Assert.Equal(0, Count(match, orange, "Triple kill"));
        Assert.Equal(0, Count(match, orange, "Double kill"));
        Assert.Equal(4 * 10 + 80, match.Score(orange.Id).Total);
    }

    [Fact]
    public void Six_kills_make_a_quad_and_a_double_and_five_a_quad_only()
    {
        var (ev, orange, blue, match) = Started();
        Kills(ev, orange, 0, 1, 2, 3, 4, 5);
        Kills(ev, blue, 0, 1, 2, 3, 4);

        Assert.Equal(["Quad kill", "Double kill"], Names(match, orange));
        Assert.Equal(60 + 80 + 20, match.Score(orange.Id).Total);
        Assert.Equal(["Quad kill"], Names(match, blue));
        Assert.Equal(50 + 80, match.Score(blue.Id).Total);
    }

    [Fact]
    public void The_window_includes_its_boundary()
    {
        var (ev, orange, blue, match) = Started();
        Kills(ev, orange, 0, 10);
        // Just outside the window: a millisecond too late
        Kills(ev, blue, 0, 10.001);

        Assert.Equal(["Double kill"], Names(match, orange));
        Assert.Empty(Names(match, blue));
    }

    [Fact]
    public void An_action_which_starts_no_streak_is_skipped_and_the_next_one_tried()
    {
        var (ev, orange, blue, match) = Started();
        // The first kill is alone, the next three make a triple
        Kills(ev, orange, 0, 11, 12, 13);
        // No triple fits from the first kill (12 s), a double does; then the next two make another double
        Kills(ev, blue, 0, 9, 12, 13);

        Assert.Equal(["Triple kill"], Names(match, orange));
        Assert.Equal(["Double kill", "Double kill"], Names(match, blue));
    }

    [Fact]
    public void Each_action_belongs_to_one_streak_at_most()
    {
        var (ev, orange, _, match) = Started();
        // A quad takes the first four; the fifth and the sixth are 9 s apart, a double
        Kills(ev, orange, 0, 1, 2, 3, 4, 13);

        var streaks = match.Streaks(orange.Id);
        Assert.Equal(["Quad kill", "Double kill"], streaks.Select(s => s.Rule.Name));
        Assert.Equal(6, streaks.SelectMany(s => s.Actions).Distinct().Count());
    }

    [Fact]
    public void A_removed_action_never_existed()
    {
        var (ev, orange, _, match) = Started();
        var kills = match.RuleNamed("Kill");
        Kills(ev, orange, 0, 1);
        ev.RemoveScore(orange.Id, kills.Id, Second(2));
        Kills(ev, orange, 3, 4, 5);

        // The kill at 1 s is removed: the four live ones (0, 3, 4, 5) make a quad
        Assert.Single(match.State.Log, e => !e.IsLive);
        Assert.Equal(["Quad kill"], Names(match, orange));
        Assert.DoesNotContain(match.Streaks(orange.Id).Single().Actions, e => !e.IsLive);
    }

    [Fact]
    public void A_streak_dissolves_when_its_action_is_removed()
    {
        var (ev, orange, _, match) = Started();
        var kills = match.RuleNamed("Kill");
        Kills(ev, orange, 0, 1);
        Assert.Equal(20 + 20, match.Score(orange.Id).Total);

        ev.RemoveScore(orange.Id, kills.Id, Second(2));

        Assert.Empty(Names(match, orange));
        Assert.Equal(10, match.Score(orange.Id).Total);
    }

    [Fact]
    public void The_minus_button_cancels_the_latest_live_action_and_never_goes_below_zero()
    {
        var (ev, orange, _, match) = Started();
        var kills = match.RuleNamed("Kill");
        Kills(ev, orange, 0, 1, 2);
        ev.RemoveScore(orange.Id, kills.Id, Second(3));
        ev.RemoveScore(orange.Id, kills.Id, Second(4));

        // The latest two went, in turn: the kill at 0 s stays
        Assert.Equal(Second(0), match.Entries(orange.Id, kills.Id).Single().Time);
        ev.RemoveScore(orange.Id, kills.Id, Second(5));
        var error = Assert.Throws<DomainException>(() => ev.RemoveScore(orange.Id, kills.Id, Second(6)));
        Assert.Equal("score.nothingToRemove", error.Code);
        Assert.Equal(0, match.ReportedCount(orange.Id, kills.Id));
    }

    [Fact]
    public void The_window_is_measured_in_match_time()
    {
        var (ev, orange, _, match) = Started();
        Kills(ev, orange, 0);
        // A two minute break in the match after it: the next kill is 1 s later in match time
        ev.RequestBreak(TimeSpan.FromMinutes(2), Second(1));
        ev.Advance(Second(121));
        Kills(ev, orange, 122);

        Assert.Equal(TimeSpan.FromSeconds(2), match.Entries(orange.Id, kill.Id).Last().MatchTime);
        Assert.Equal(["Double kill"], Names(match, orange));
    }

    [Fact]
    public void Streaks_of_different_actions_are_counted_separately()
    {
        var (ev, orange, _, match) = Started();
        var coins = match.RuleNamed("Coin");
        ev.Add(orange, coins, Second(0));
        Kills(ev, orange, 1);
        ev.Add(orange, coins, Second(2));
        Kills(ev, orange, 3);
        ev.Add(orange, coins, Second(4));

        Assert.Equal(["Double kill", "Coin combo"], Names(match, orange));
        Assert.Equal(20 + 3 + 20 + 15, match.Score(orange.Id).Total);
    }

    [Fact]
    public void The_streak_counts_for_the_member_who_logged_its_first_action()
    {
        var (ev, orange, _, match) = Started();
        var kills = match.RuleNamed("Kill");
        var anna = orange.MemberNamed("Anna").Id;
        var bence = orange.MemberNamed("Bence").Id;
        ev.Add(orange, kills, Second(0), member: anna);
        ev.Add(orange, kills, Second(1), times: 3, member: bence);
        // Coins are counted for the team only: their combo counts for nobody
        ev.Add(orange, match.RuleNamed("Coin"), Second(2), times: 3);

        var quadKill = match.Streaks(orange.Id).First();
        Assert.Equal(anna, quadKill.MemberId);
        Assert.Equal(Second(1), quadKill.Time);
        Assert.Equal(10 + 80, match.MemberScore(orange.Id, anna));
        Assert.Equal(30, match.MemberScore(orange.Id, bence));
    }

    [Fact]
    public void Teams_cannot_report_or_remove_a_streak()
    {
        var (ev, orange, _, match) = Started();
        var quadKill = match.RuleNamed("Quad kill");

        Assert.Equal("score.streak", Assert.Throws<DomainException>(() => ev.Add(orange, quadKill, Second(1))).Code);
        Assert.Equal("score.streak", Assert.Throws<DomainException>(() => ev.RemoveScore(orange.Id, quadKill.Id, Second(1))).Code);
        Assert.Empty(match.State.Log);
    }

    [Fact]
    public void Streaks_reported_by_hand_before_are_ignored()
    {
        var (ev, orange, _, match) = Started();
        var quadKill = match.RuleNamed("Quad kill");
        var anna = orange.MemberNamed("Anna").Id;
        // Saved by an earlier version, which let the team report streaks, and corrected by its referee
        match.State.Log.Add(new ScoreEntry { Id = NewId(), Time = Second(1), MatchTime = TimeSpan.FromSeconds(1), TeamId = orange.Id, RuleId = quadKill.Id, MemberId = anna });
        match.State.Adjustments[orange.Id] = new() { [quadKill.Id] = 2 };

        Assert.Equal(0, match.Score(orange.Id).Total);
        Assert.Equal(0, match.MemberScore(orange.Id, anna));
        Assert.Equal(0, Count(match, orange, "Quad kill"));
    }

    [Fact]
    public void The_referee_corrects_the_action_and_the_streaks_follow()
    {
        var (ev, orange, blue, match) = Started();
        var kills = match.RuleNamed("Kill");
        Kills(ev, orange, 0, 1, 2, 3);
        Kills(ev, blue, 0, 1, 2);
        ev.EndMatch(EndReason.Referee, Second(10));

        // A streak cannot be corrected itself
        var error = Assert.Throws<DomainException>(() => ev.Certify(orange, match.RuleNamed("Quad kill"), -1, Second(11)));
        Assert.Equal("adjust.streak", error.Code);

        // One kill less takes off the latest one: the quad becomes a triple; one more kill has no time, no streak
        ev.Certify(new Dictionary<Guid, Dictionary<Guid, int>>
        {
            [orange.Id] = new() { [kills.Id] = -1 },
            [blue.Id] = new() { [kills.Id] = 1 }
        }, Second(12));

        Assert.Equal(["Triple kill"], Names(match, orange));
        Assert.Equal(30 + 40, match.Score(orange.Id).Total);
        Assert.Equal(["Triple kill"], Names(match, blue));
        Assert.Equal(40 + 40, match.Score(blue.Id).Total);
        Assert.Equal(30 + 40, Results.Event(ev).Totals[orange.Id]);
    }

    [Fact]
    public void The_certification_knows_the_streaks_left_after_each_correction()
    {
        var (ev, orange, _, match) = Started();
        Kills(ev, orange, 0, 1, 2, 3);

        // Index: the number of kills the referee takes off
        Assert.Equal([1, 0, 0, 0, 0], match.CountsWithout(orange.Id, match.RuleNamed("Quad kill")));
        Assert.Equal([0, 1, 0, 0, 0], match.CountsWithout(orange.Id, match.RuleNamed("Triple kill")));
        Assert.Equal([0, 0, 1, 0, 0], match.CountsWithout(orange.Id, match.RuleNamed("Double kill")));
        Assert.Equal([0], match.CountsWithout(orange.Id, match.RuleNamed("Coin combo")));
    }

    [Fact]
    public void A_streak_whose_limit_is_reached_leaves_its_actions_to_the_others()
    {
        var limited = Shooter();
        limited.Rules.Single(r => r.Name == "Quad kill").Limit = 1;
        var (ev, orange, _, match) = Started(limited);
        Kills(ev, orange, 0, 1, 2, 3, 4, 5, 6, 7);

        Assert.Equal(["Quad kill", "Triple kill"], Names(match, orange));
        Assert.Equal(1, Count(match, orange, "Quad kill"));
    }

    [Fact]
    public void Of_streaks_with_the_same_count_the_one_paying_more_is_tried_first()
    {
        // A quick double (within 2 s) pays more than the usual one
        var (ev, orange, blue, match) = Started(Shooter(Streak("Quick double", 2, 2, 30)));
        Kills(ev, orange, 0, 1);
        Kills(ev, blue, 0, 5);

        Assert.Equal(["Quick double"], Names(match, orange));
        Assert.Equal(["Double kill"], Names(match, blue));
    }

    [Fact]
    public void Switched_off_streaks_are_not_counted()
    {
        var game = Shooter();
        game.Rules.Single(r => r.Name == "Quad kill").IsActive = false;
        var (ev, orange, _, match) = Started(game);
        Kills(ev, orange, 0, 1, 2, 3);

        Assert.Equal(["Triple kill"], Names(match, orange));
    }
}
