using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Templates;

namespace Gameboard.Server.Tests;

/// <summary>Sample data matching the mockups: the platformer race, Team Orange and Team Blue.</summary>
public static class Sample
{
    public static readonly DateTimeOffset T0 = new(2026, 12, 4, 17, 30, 0, TimeSpan.FromHours(1));

    public static Game Game()
    {
        var enemies = new ScoringRule { Name = "Enemies defeated", Icon = "⚔", Type = RuleType.Positive, Points = 25, IsPerMember = true };
        return new Game
        {
            Name = "Platformer race",
            Description = "Race to the summit",
            Icon = "🏔",
            MatchLength = TimeSpan.FromMinutes(25),
            HotSeatInterval = TimeSpan.FromSeconds(60),
            SpySwapInterval = TimeSpan.FromMinutes(3),
            Rules =
            [
                new ScoringRule { Name = "Reach the summit", Type = RuleType.Objective, Points = 200, FirstTeamBonus = 100 },
                new ScoringRule { Name = "Finish the level", Type = RuleType.Finish, Points = 300 },
                new ScoringRule { Name = "Coins collected", Description = "Gold coins only", Type = RuleType.Positive, Points = 10, Limit = 20, IsPerMember = true },
                enemies,
                new ScoringRule { Name = "Combo streak", Type = RuleType.Streak, Points = 50, Streak = new StreakDefinition(enemies.Id, 5, 10) },
                new ScoringRule { Name = "Falls", Type = RuleType.Negative, Points = -20, IsPerMember = true },
                new ScoringRule { Name = "Old rule", Type = RuleType.Positive, Points = 5, IsActive = false }
            ]
        };
    }

    public static EventTemplate Template(Game game) => new()
    {
        Name = "Friday team building",
        Description = "Two rounds",
        PlannedStartTime = new TimeOnly(17, 30),
        Agenda =
        [
            new TemplateItem { Game = game.Clone() },
            new TemplateItem { BreakDuration = TimeSpan.FromMinutes(10) },
            new TemplateItem { Game = game.Clone() }
        ]
    };

    /// <summary>
    /// An event in the middle of the agenda, with every kind of stored fact: teams with members, photos and PINs,
    /// scores (removed ones too), a decided claim, a time extension, a break during the match, an end and a resume,
    /// certification adjustments, hot seat roles and a started break.
    /// </summary>
    public static GameEvent PlayedEvent(Game? game = null)
    {
        var ev = Template(game ?? Game()).StartEvent(T0.AddHours(-1), T0);
        ev.RefereePinHash = "referee-hash";
        ev.RefereeSessionId = Guid.NewGuid();
        var orange = ev.CreateTeam("Team Orange", "#FF8A3D", "orange-hash");
        orange.SessionId = Guid.NewGuid();
        ev.AddMember(orange.Id, "Anna", "anna.jpg", photoConsent: true);
        ev.AddMember(orange.Id, "Bence");
        ev.AddMember(orange.Id, "Csaba");
        var blue = ev.CreateTeam("Team Blue", "#3DA5FF", "blue-hash");
        ev.AddMember(blue.Id, "Gergő");
        ev.AddMember(blue.Id, "Hanna");
        ev.ApproveTeam(orange.Id, true);
        ev.ApproveTeam(blue.Id, true);

        ev.StartMatch(T0);
        var match = ev.CurrentMatch!;
        var coins = match.Game.Rules.Single(r => r.Name == "Coins collected");
        var summit = match.Game.Rules.Single(r => r.Name == "Reach the summit");
        var falls = match.Game.Rules.Single(r => r.Name == "Falls");
        ev.AddScore(match.Id, Guid.NewGuid(), orange.Id, coins.Id, null, T0.AddSeconds(20));
        ev.AddScore(match.Id, Guid.NewGuid(), orange.Id, coins.Id, null, T0.AddSeconds(30));
        ev.RemoveScore(match.Id, orange.Id, coins.Id, T0.AddSeconds(40));
        ev.AddScore(match.Id, Guid.NewGuid(), blue.Id, falls.Id, null, T0.AddSeconds(50));
        var claim = Guid.NewGuid();
        ev.ReportObjective(match.Id, claim, orange.Id, summit.Id, T0.AddMinutes(2));
        ev.DecideClaim(claim, true, T0.AddMinutes(2).AddSeconds(10));
        ev.ChangeTime(TimeSpan.FromMinutes(5), T0.AddMinutes(3));
        ev.RequestBreak(TimeSpan.FromMinutes(2), T0.AddMinutes(3).AddSeconds(30));
        ev.Advance(T0.AddMinutes(10));
        ev.EndMatch(EndReason.Referee, T0.AddMinutes(12));
        ev.ResumeMatch(TimeSpan.Zero, T0.AddMinutes(13));
        ev.EndMatch(EndReason.Referee, T0.AddMinutes(14));
        ev.Certify(new Dictionary<Guid, Dictionary<Guid, int>> { [blue.Id] = new() { [coins.Id] = 3 } }, T0.AddMinutes(15));
        ev.Advance(T0.AddMinutes(16));
        return ev;
    }
}
