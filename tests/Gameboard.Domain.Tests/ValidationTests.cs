using Gameboard.Domain.Games;
using Gameboard.Domain.Templates;
using static Gameboard.Domain.Tests.TestData;

namespace Gameboard.Domain.Tests;

/// <summary>Settings checks of scoring rules, games and event templates.</summary>
public sealed class ValidationTests
{
    private readonly TestData data = new();

    private static ScoringRule Rule(RuleType type, int points) => new() { Name = "Rule", Type = type, Points = points };

    private static string Code(Action validate) => Assert.Throws<DomainException>(validate).Code;

    [Fact]
    public void Rules_need_a_name_and_points_matching_their_type()
    {
        Assert.Equal("rule.nameRequired", Code(new ScoringRule { Name = " ", Type = RuleType.Positive, Points = 10 }.Validate));
        Assert.Equal("rule.negativePoints", Code(Rule(RuleType.Negative, 0).Validate));
        Assert.Equal("rule.positivePoints", Code(Rule(RuleType.Positive, 0).Validate));
        Assert.Equal("rule.positivePoints", Code(Rule(RuleType.Objective, -5).Validate));
    }

    [Fact]
    public void Limits_are_for_counted_rules_and_bonuses_for_objectives()
    {
        var zeroLimit = Rule(RuleType.Positive, 10);
        zeroLimit.Limit = 0;
        Assert.Equal("rule.limit", Code(zeroLimit.Validate));

        var limitedObjective = Rule(RuleType.Objective, 100);
        limitedObjective.Limit = 1;
        Assert.Equal("rule.limitOnObjective", Code(limitedObjective.Validate));

        var actionBonus = Rule(RuleType.Positive, 10);
        actionBonus.FirstTeamBonus = 50;
        Assert.Equal("rule.bonusOnAction", Code(actionBonus.Validate));

        var zeroBonus = Rule(RuleType.Finish, 100);
        zeroBonus.FirstTeamBonus = 0;
        Assert.Equal("rule.bonus", Code(zeroBonus.Validate));
    }

    [Theory]
    [InlineData(5, 10, true)]
    [InlineData(1, 10, false)]
    [InlineData(5, 0, false)]
    public void Streaks_need_at_least_two_actions_within_a_positive_window(int count, int windowSeconds, bool valid)
    {
        var streak = Rule(RuleType.Streak, 50);
        streak.Streak = new StreakDefinition(Guid.NewGuid(), count, windowSeconds);
        if (valid) streak.Validate();
        else Assert.Equal("rule.streakDefinition", Code(streak.Validate));

        Assert.Equal("rule.streakDefinition", Code(Rule(RuleType.Streak, 50).Validate));
    }

    [Fact]
    public void Games_need_a_name_a_length_and_valid_intervals()
    {
        data.Platformer().Validate();

        var game = data.Platformer();
        game.Name = "";
        Assert.Equal("game.nameRequired", Code(game.Validate));

        game = data.Platformer(minutes: 0);
        Assert.Equal("game.matchLength", Code(game.Validate));

        game = data.Platformer();
        game.HotSeatInterval = TimeSpan.FromSeconds(-1);
        Assert.Equal("game.interval", Code(game.Validate));

        game = data.Platformer();
        game.SpySwapInterval = TimeSpan.FromSeconds(-1);
        Assert.Equal("game.interval", Code(game.Validate));

        game = data.Platformer();
        game.Rules[0].Name = "";
        Assert.Equal("rule.nameRequired", Code(game.Validate));
    }

    [Fact]
    public void A_streak_must_be_based_on_a_positive_action_of_the_game()
    {
        var game = data.Platformer();
        var combo = game.Rules.Single(r => r.Type == RuleType.Streak);

        combo.Streak = combo.Streak! with { BaseRuleId = Guid.NewGuid() };
        Assert.Equal("rule.streakBase", Code(game.Validate));

        combo.Streak = combo.Streak with { BaseRuleId = game.Rules.Single(r => r.Type == RuleType.Negative).Id };
        Assert.Equal("rule.streakBase", Code(game.Validate));
    }

    [Fact]
    public void A_new_version_of_a_game_keeps_every_rule()
    {
        var game = data.Platformer();
        var next = game.Clone();
        next.Rules[0].IsActive = false;
        next.Rules.Add(Rule(RuleType.Positive, 5));
        next.CheckReplaces(game);

        next.Rules.RemoveAt(1);
        Assert.Equal("rule.deleted", Code(() => next.CheckReplaces(game)));
    }

    [Fact]
    public void Templates_need_a_name_two_teams_and_a_match()
    {
        data.Template().Validate();

        var template = data.Template();
        template.Name = " ";
        Assert.Equal("template.nameRequired", Code(template.Validate));

        template = data.Template();
        template.MaxTeams = 1;
        Assert.Equal("template.maxTeams", Code(template.Validate));
        template.MaxTeams = 5; // the scoreboard has two panels
        Assert.Equal("template.maxTeams", Code(template.Validate));

        template = data.Template();
        template.Agenda.RemoveAll(i => i.Game is not null);
        Assert.Equal("template.noMatch", Code(template.Validate));
    }

    [Fact]
    public void Template_items_are_either_a_valid_match_or_a_valid_break()
    {
        var template = data.Template();
        template.Agenda.Add(new TemplateItem());
        Assert.Equal("template.item", Code(template.Validate));

        template = data.Template();
        template.Agenda.Add(new TemplateItem { Game = data.Platformer(), BreakDuration = TimeSpan.FromMinutes(5) });
        Assert.Equal("template.item", Code(template.Validate));

        template = data.Template();
        template.Agenda.Add(new TemplateItem { BreakDuration = TimeSpan.Zero });
        Assert.Equal("break.duration", Code(template.Validate));

        template = data.Template();
        template.Agenda.Add(new TemplateItem { BreakDuration = TimeSpan.FromHours(4) });
        template.Validate();
        template.Agenda[^1].BreakDuration = TimeSpan.FromHours(4).Add(TimeSpan.FromSeconds(1));
        Assert.Equal("break.tooLong", Code(template.Validate));

        template = data.Template(data.Platformer(minutes: 0));
        Assert.Equal("game.matchLength", Code(template.Validate));
    }

    [Fact]
    public void Names_fit_on_the_screens()
    {
        var name = new string('N', 40);
        var tooLong = name + "N";
        var game = data.Platformer();
        game.Name = name;
        game.Rules[0].Name = name;
        game.Validate();
        game.Name = tooLong;
        Assert.Equal("name.tooLong", Code(game.Validate));
        game.Name = name;
        game.Rules[0].Name = tooLong;
        Assert.Equal("name.tooLong", Code(game.Validate));

        var template = data.Template();
        template.Name = tooLong;
        Assert.Equal("name.tooLong", Code(template.Validate));

        var (ev, orange, _) = data.Event();
        ev.MaxTeams = 3;
        Assert.Equal("name.tooLong", Code(() => ev.CreateTeam(tooLong, "#36D399", null)));
        Assert.Equal("name.tooLong", Code(() => ev.AddMember(orange.Id, tooLong)));
        Assert.Equal("name.tooLong", Code(() => ev.UpdateMember(orange.Id, orange.Members[0].Id, tooLong, null, false)));
        Assert.Equal("name.tooLong", Code(() => ev.UpdateDetails(tooLong, "", T0)));
        // Surrounding spaces do not count
        Assert.Equal(name, ev.AddMember(orange.Id, $"  {name}  ").Name);
    }

    [Fact]
    public void The_planned_start_is_the_template_time_on_the_event_day()
    {
        Assert.Equal(T0, data.Template().PlannedStartOn(new DateOnly(2026, 12, 4), TimeSpan.FromHours(1)));
    }
}
