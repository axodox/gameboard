using Gameboard.Domain.Events;

namespace Gameboard.Domain.Logic;

public enum ItemStatus
{
    /// <summary>Certified match or finished break.</summary>
    Done,
    Abandoned,

    /// <summary>A played match excluded from the results.</summary>
    Excluded,
    Running,

    /// <summary>The match ended and waits for certification.</summary>
    Ended,

    /// <summary>The first item which has not started.</summary>
    Next,
    Upcoming
}

public sealed record ScheduledItem(AgendaItem Item, DateTimeOffset Start, DateTimeOffset End, ItemStatus Status);

/// <summary>Agenda times: actual times for what happened, estimates for the rest (everything shifts when something runs long).</summary>
public static class Schedule
{
    public static IReadOnlyList<ScheduledItem> Compute(GameEvent ev, DateTimeOffset now)
    {
        var result = new List<ScheduledItem>();
        var cursor = ev.PlannedStart;
        var nextAssigned = false;

        // Items which have not started yet follow each other from the end of the previous one (or now, if that is later)
        void AddUpcoming(AgendaItem item, TimeSpan length)
        {
            var start = Time.Max(cursor, now);
            result.Add(new(item, start, start + length, nextAssigned ? ItemStatus.Upcoming : ItemStatus.Next));
            nextAssigned = true;
            cursor = start + length;
        }

        foreach (var item in ev.Agenda)
        {
            switch (item)
            {
                // Only played matches are excluded: they started and ended, and do not move the cursor
                case MatchItem { IsActive: false } match:
                    result.Add(new(match, match.State.StartedAt!.Value, match.State.EndedAt!.Value, ItemStatus.Excluded));
                    break;

                case MatchItem { IsStarted: true } match:
                    {
                        var start = match.State.StartedAt!.Value;
                        var status = match.Status(now);
                        DateTimeOffset end;
                        switch (status)
                        {
                            case MatchStatus.Certified or MatchStatus.Abandoned:
                                end = match.State.EndedAt!.Value; // only ended matches are certified or abandoned
                                cursor = match.State.CompletedAt!.Value;
                                break;
                            case MatchStatus.Ended:
                                end = match.State.EndedAt!.Value;
                                cursor = Time.Max(end, now); // the break starts once it is certified
                                break;
                            default:
                                end = match.EstimatedEnd() ?? now;
                                if (end < now) end = now;
                                cursor = end;
                                break;
                        }
                        result.Add(new(match, start, end, status switch
                        {
                            MatchStatus.Certified => ItemStatus.Done,
                            MatchStatus.Abandoned => ItemStatus.Abandoned,
                            MatchStatus.Ended => ItemStatus.Ended,
                            _ => ItemStatus.Running
                        }));
                        break;
                    }

                case BreakItem { IsStarted: true } breakItem:
                    {
                        var end = breakItem.EndsAt!.Value;
                        result.Add(new(breakItem, breakItem.StartedAt!.Value, end, breakItem.IsComplete ? ItemStatus.Done : ItemStatus.Running));
                        cursor = end;
                        break;
                    }

                case MatchItem match:
                    AddUpcoming(match, match.TotalLength());
                    break;

                case BreakItem breakItem:
                    AddUpcoming(breakItem, breakItem.Duration);
                    break;
            }
        }
        return result;
    }

    /// <summary>Estimated end of the whole event.</summary>
    public static DateTimeOffset EstimatedEnd(GameEvent ev, DateTimeOffset now)
    {
        var items = Compute(ev, now).Where(i => i.Status != ItemStatus.Excluded).ToList();
        return items.Count == 0 ? ev.PlannedStart : items.Max(i => i.End);
    }
}
