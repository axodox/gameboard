using Gameboard.Domain.Events;
using Gameboard.Domain.Games;

namespace Gameboard.Domain.Templates;

public sealed class TemplateItem
{
    public Guid Id { get; set; } = Guid.NewGuid();

    /// <summary>Set for matches: the template's own copy of the game (its rules can be tuned per match).</summary>
    public Game? Game { get; set; }

    /// <summary>Set for breaks.</summary>
    public TimeSpan? BreakDuration { get; set; }
}

public sealed class EventTemplate
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public bool IsActive { get; set; } = true;
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";

    /// <summary>Time of day the agenda times are computed from.</summary>
    public TimeOnly PlannedStartTime { get; set; } = new(17, 30);

    public int MaxTeams { get; set; } = 2;
    public List<TemplateItem> Agenda { get; set; } = [];

    public void Validate()
    {
        Guard.Name(Name, "template.nameRequired", "The template needs a name.");
        // The scoreboard shows two teams side by side
        if (MaxTeams != 2) throw new DomainException("template.maxTeams", "This version plays with two teams.");
        foreach (var item in Agenda)
        {
            if ((item.Game is null) == (item.BreakDuration is null)) throw new DomainException("template.item", "An agenda item is either a match or a break.");
            item.Game?.Validate();
            if (item.BreakDuration is { } duration) Guard.BreakDuration(duration);
        }
        if (!Agenda.Any(i => i.Game is not null)) throw new DomainException("template.noMatch", "The agenda needs at least one match.");
    }

    /// <summary>Starts an event: a copy of the template, so later template edits do not change it.</summary>
    public GameEvent StartEvent(DateTimeOffset now, DateTimeOffset plannedStart)
    {
        Validate();
        return new GameEvent
        {
            TemplateId = Id,
            Name = Name,
            Description = Description,
            MaxTeams = MaxTeams,
            CreatedAt = now,
            PlannedStart = plannedStart,
            Agenda = Agenda.Select(item => item.Game is not null
                ? (AgendaItem)new MatchItem { Game = item.Game.Clone() }
                : new BreakItem { Duration = item.BreakDuration!.Value }).ToList()
        };
    }

    /// <summary>The planned start on the given day, in the given time zone offset.</summary>
    public DateTimeOffset PlannedStartOn(DateOnly day, TimeSpan offset) =>
        new(day.ToDateTime(PlannedStartTime), offset);
}
