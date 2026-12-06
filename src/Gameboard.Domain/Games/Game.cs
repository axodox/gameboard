namespace Gameboard.Domain.Games;

/// <summary>How a scoring rule earns points.</summary>
public enum RuleType
{
    /// <summary>Achieved once per match, claimed by the team and approved by the referee.</summary>
    Objective,

    /// <summary>Like an objective, and it also signals that the team finished the game.</summary>
    Finish,

    /// <summary>Counted action earning points each time.</summary>
    Positive,

    /// <summary>Counted action subtracting points each time.</summary>
    Negative,

    /// <summary>Counted like a positive action; reported by the team when the game shows a streak.</summary>
    Streak
}

/// <summary>Streak definition: <see cref="Count"/> × the base action within <see cref="WindowSeconds"/>.</summary>
public sealed record StreakDefinition(Guid BaseRuleId, int Count, int WindowSeconds);

public sealed class ScoringRule
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public bool IsActive { get; set; } = true;
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public string Icon { get; set; } = "";
    public RuleType Type { get; set; }

    /// <summary>Points per instance, negative for <see cref="RuleType.Negative"/>.</summary>
    public int Points { get; set; }

    /// <summary>Points can be attributed to members (member scores are for information only).</summary>
    public bool IsPerMember { get; set; }

    /// <summary>Objectives: extra points for the team with the earliest approved claim.</summary>
    public int? FirstTeamBonus { get; set; }

    /// <summary>Counted rules: the most instances which grant points.</summary>
    public int? Limit { get; set; }

    public StreakDefinition? Streak { get; set; }

    public bool IsClaimed => Type is RuleType.Objective or RuleType.Finish;
    public bool IsCounted => !IsClaimed;

    public ScoringRule Clone() => (ScoringRule)MemberwiseClone();

    /// <summary>Checks the rule's settings, throws <see cref="DomainException"/> when invalid.</summary>
    public void Validate()
    {
        if (string.IsNullOrWhiteSpace(Name)) throw new DomainException("rule.nameRequired", "A rule needs a name.");
        switch (Type)
        {
            case RuleType.Negative when Points >= 0:
                throw new DomainException("rule.negativePoints", "Negative actions must subtract points.");
            case RuleType.Objective or RuleType.Finish or RuleType.Positive or RuleType.Streak when Points <= 0:
                throw new DomainException("rule.positivePoints", "This rule type must earn points.");
        }
        if (Limit is <= 0) throw new DomainException("rule.limit", "The limit must be at least 1.");
        if (Limit is not null && IsClaimed) throw new DomainException("rule.limitOnObjective", "Objectives can be achieved only once, they have no limit.");
        if (FirstTeamBonus is not null && !IsClaimed) throw new DomainException("rule.bonusOnAction", "Only objectives can have a first team bonus.");
        if (FirstTeamBonus is <= 0) throw new DomainException("rule.bonus", "The first team bonus must be positive.");
        if (Type == RuleType.Streak && Streak is null) throw new DomainException("rule.streakDefinition", "A streak needs its definition.");
        if (Streak is { Count: < 2 } or { WindowSeconds: <= 0 }) throw new DomainException("rule.streakDefinition", "A streak needs at least 2 actions within a positive time window.");
    }
}

public sealed class Game
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public bool IsActive { get; set; } = true;
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public string Icon { get; set; } = "";
    public TimeSpan MatchLength { get; set; } = TimeSpan.FromMinutes(20);

    /// <summary>Length of a hot seat round, zero when the game is not hot seat.</summary>
    public TimeSpan HotSeatInterval { get; set; }

    /// <summary>Spy swap interval, zero for no spies. In hot seat games it is only an on / off flag.</summary>
    public TimeSpan SpySwapInterval { get; set; }

    public List<ScoringRule> Rules { get; set; } = [];

    public bool IsHotSeat => HotSeatInterval > TimeSpan.Zero;
    public bool HasSpies => SpySwapInterval > TimeSpan.Zero;

    public IEnumerable<ScoringRule> ActiveRules => Rules.Where(r => r.IsActive);

    public ScoringRule Rule(Guid id) =>
        Rules.FirstOrDefault(r => r.Id == id) ?? throw new DomainException("rule.notFound", "No such scoring rule.");

    /// <summary>Deep copy, used when a match takes its own copy of the game.</summary>
    public Game Clone()
    {
        var copy = (Game)MemberwiseClone();
        copy.Rules = Rules.Select(r => r.Clone()).ToList();
        return copy;
    }

    /// <summary>
    /// Checks that this new version of a game keeps every rule of <paramref name="previous"/>: rules are removed with
    /// their <see cref="ScoringRule.IsActive"/> flag, so references to them (streaks, score entries) cannot break.
    /// </summary>
    public void CheckReplaces(Game previous)
    {
        if (previous.Rules.Any(old => Rules.All(rule => rule.Id != old.Id)))
            throw new DomainException("rule.deleted", "Rules cannot be deleted, switch them off instead.");
    }

    public void Validate()
    {
        if (string.IsNullOrWhiteSpace(Name)) throw new DomainException("game.nameRequired", "A game needs a name.");
        if (MatchLength <= TimeSpan.Zero) throw new DomainException("game.matchLength", "The match length must be positive.");
        if (HotSeatInterval < TimeSpan.Zero || SpySwapInterval < TimeSpan.Zero) throw new DomainException("game.interval", "Intervals cannot be negative.");
        foreach (var rule in Rules) rule.Validate();
        foreach (var rule in Rules.Where(r => r.Streak is not null))
        {
            var baseRule = Rules.FirstOrDefault(r => r.Id == rule.Streak!.BaseRuleId);
            if (baseRule is null || baseRule.Type != RuleType.Positive)
                throw new DomainException("rule.streakBase", "A streak must be based on one of the game's positive actions.");
        }
    }
}
