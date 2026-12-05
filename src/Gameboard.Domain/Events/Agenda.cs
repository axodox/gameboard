using System.Text.Json.Serialization;
using Gameboard.Domain.Games;

namespace Gameboard.Domain.Events;

[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]
[JsonDerivedType(typeof(MatchItem), "match")]
[JsonDerivedType(typeof(BreakItem), "break")]
public abstract class AgendaItem
{
    public Guid Id { get; set; } = Guid.NewGuid();

    /// <summary>False when a played match is excluded from the results (restorable).</summary>
    public bool IsActive { get; set; } = true;

    public abstract bool IsStarted { get; }
    public abstract bool IsComplete { get; }

    /// <summary>When it was certified, abandoned or ended (breaks).</summary>
    public abstract DateTimeOffset? CompletedAt { get; }
}

public sealed class MatchItem : AgendaItem
{
    /// <summary>The match's own copy of the game, editable until it starts.</summary>
    public Game Game { get; set; } = new();

    /// <summary>"Start at HH:MM": starts on its own at its computed time.</summary>
    public bool StartAtSchedule { get; set; }

    /// <summary>Set on a replay: the original it replaces.</summary>
    public Guid? ReplayOfId { get; set; }

    public MatchState State { get; set; } = new();

    public override bool IsStarted => State.IsStarted;
    public override bool IsComplete => State.IsComplete;
    public override DateTimeOffset? CompletedAt => State.CompletedAt;
}

public sealed class BreakItem : AgendaItem
{
    public TimeSpan Duration { get; set; } = TimeSpan.FromMinutes(10);

    /// <summary>The referee's changes (−1 / +1 / +5 min) while it runs.</summary>
    public TimeSpan Adjustment { get; set; }

    public DateTimeOffset? StartedAt { get; set; }
    public DateTimeOffset? EndedAt { get; set; }

    public DateTimeOffset? EndsAt => EndedAt ?? StartedAt + Duration + Adjustment;

    public override bool IsStarted => StartedAt is not null;
    public override bool IsComplete => EndedAt is not null;
    public override DateTimeOffset? CompletedAt => EndedAt;
}
