using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Templates;

namespace Gameboard.Domain.Tests;

/// <summary>Sample data matching the mockups: the platformer race, Team Orange (5) and Team Blue (4).</summary>
public sealed class TestData
{
    public static readonly DateTimeOffset T0 = new(2026, 12, 4, 17, 30, 0, TimeSpan.FromHours(1));

    public readonly ScoringRule Summit = new() { Name = "Reach the summit", Type = RuleType.Objective, Points = 200, FirstTeamBonus = 100 };
    public readonly ScoringRule Finish = new() { Name = "Finish the level", Type = RuleType.Finish, Points = 300 };
    public readonly ScoringRule Coins = new() { Name = "Coins collected", Type = RuleType.Positive, Points = 10, Limit = 20, IsPerMember = true };
    public readonly ScoringRule Enemies = new() { Name = "Enemies defeated", Type = RuleType.Positive, Points = 25, IsPerMember = true };
    public readonly ScoringRule Combo;
    public readonly ScoringRule Falls = new() { Name = "Falls", Type = RuleType.Negative, Points = -20, IsPerMember = true };

    public TestData()
    {
        Combo = new ScoringRule { Name = "Combo streak", Type = RuleType.Streak, Points = 50, Streak = new StreakDefinition(Enemies.Id, 5, 10) };
    }

    public Game Platformer(bool hotSeat = true, bool spies = true, int minutes = 25) => new()
    {
        Name = "Platformer race",
        MatchLength = TimeSpan.FromMinutes(minutes),
        HotSeatInterval = hotSeat ? TimeSpan.FromSeconds(60) : TimeSpan.Zero,
        SpySwapInterval = spies ? TimeSpan.FromMinutes(3) : TimeSpan.Zero,
        Rules = [Summit.Clone(), Finish.Clone(), Coins.Clone(), Enemies.Clone(), Combo.Clone(), Falls.Clone()]
    };

    public EventTemplate Template(Game? game = null) => new()
    {
        Name = "Friday team building",
        Agenda =
        [
            new TemplateItem { Game = game ?? Platformer() },
            new TemplateItem { BreakDuration = TimeSpan.FromMinutes(10) },
            new TemplateItem { Game = game ?? Platformer() }
        ]
    };

    /// <summary>An event with both teams created (not approved yet).</summary>
    public (GameEvent Event, Team Orange, Team Blue) Event(Game? game = null)
    {
        var ev = Template(game).StartEvent(T0.AddMinutes(-60), T0);
        var orange = ev.CreateTeam("Team Orange", "#FF8A3D", "hash");
        foreach (var name in new[] { "Anna", "Bence", "Csaba", "Dóra", "Emese" }) ev.AddMember(orange.Id, name);
        var blue = ev.CreateTeam("Team Blue", "#3DA5FF", "hash");
        foreach (var name in new[] { "Gergő", "Hanna", "István", "Judit" }) ev.AddMember(blue.Id, name);
        return (ev, orange, blue);
    }

    /// <summary>Teams approved and the first match started at <see cref="T0"/>.</summary>
    public (GameEvent Event, Team Orange, Team Blue, MatchItem Match) Started(Game? game = null)
    {
        var (ev, orange, blue) = Event(game);
        ev.ApproveTeam(orange.Id, true);
        ev.ApproveTeam(blue.Id, true);
        ev.StartMatch(T0);
        return (ev, orange, blue, ev.CurrentMatch!);
    }

    public static DateTimeOffset At(int minutes, int seconds = 0) => T0.AddMinutes(minutes).AddSeconds(seconds);

    public static Guid NewId() => Guid.NewGuid();
}

public static class EventTestExtensions
{
    /// <summary>Certifies the current match without adjustments.</summary>
    public static void Certify(this GameEvent ev, DateTimeOffset now) =>
        ev.Certify(new Dictionary<Guid, Dictionary<Guid, int>>(), now);

    /// <summary>Certifies with one adjustment.</summary>
    public static void Certify(this GameEvent ev, Team team, ScoringRule rule, int adjustment, DateTimeOffset now) =>
        ev.Certify(new Dictionary<Guid, Dictionary<Guid, int>> { [team.Id] = new() { [rule.Id] = adjustment } }, now);

    public static ScoringRule RuleNamed(this MatchItem match, string name) => match.Game.Rules.Single(r => r.Name == name);

    /// <summary>The match a phone would score in: the current agenda item (the last match once all are played).</summary>
    public static Guid PhoneMatchId(this GameEvent ev) => ev.CurrentItem?.Id ?? ev.Matches.Last().Id;

    public static void Add(this GameEvent ev, Team team, ScoringRule rule, DateTimeOffset now, int times = 1, Guid? member = null)
    {
        for (var i = 0; i < times; i++) ev.AddScore(ev.PhoneMatchId(), Guid.NewGuid(), team.Id, rule.Id, member, now);
    }

    public static Guid Report(this GameEvent ev, Team team, ScoringRule rule, DateTimeOffset now)
    {
        var id = Guid.NewGuid();
        ev.ReportObjective(ev.PhoneMatchId(), id, team.Id, rule.Id, now);
        return id;
    }

    public static void RemoveScore(this GameEvent ev, Guid teamId, Guid ruleId, DateTimeOffset now) =>
        ev.RemoveScore(ev.PhoneMatchId(), teamId, ruleId, now);

    public static void CancelReport(this GameEvent ev, Guid teamId, Guid ruleId, DateTimeOffset now) =>
        ev.CancelReport(ev.PhoneMatchId(), teamId, ruleId, now);

    public static Member MemberNamed(this Team team, string name) => team.Members.Single(m => m.Name == name);
}
