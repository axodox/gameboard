using Gameboard.Domain.Events;

namespace Gameboard.Domain.Logic;

/// <summary>
/// Match time: the time the match actually ran, which excludes breaks during the match
/// and the time it was ended before being resumed.
/// </summary>
public static class MatchClock
{
    /// <summary>Planned length plus all extensions (never below the elapsed time: shortening is capped at the time left).</summary>
    public static TimeSpan TotalLength(this MatchItem match) =>
        match.Game.MatchLength + match.State.Extensions.Aggregate(TimeSpan.Zero, (sum, e) => sum + e.Amount);

    /// <summary>Elapsed match time at <paramref name="now"/>.</summary>
    public static TimeSpan Elapsed(this MatchItem match, DateTimeOffset now)
    {
        var state = match.State;
        if (state.StartedAt is not { } start || now <= start) return TimeSpan.Zero;

        var elapsed = now - start;
        foreach (var (from, to) in Frozen(state))
        {
            if (from >= now) continue; // a queued break
            elapsed -= (to is { } end && end < now ? end : now) - from;
        }
        return elapsed;
    }

    public static TimeSpan TimeLeft(this MatchItem match, DateTimeOffset now)
    {
        var left = match.TotalLength() - match.Elapsed(now);
        return left < TimeSpan.Zero ? TimeSpan.Zero : left;
    }

    /// <summary>
    /// The wall clock time when the match time reaches <paramref name="matchTime"/>, counting the breaks
    /// already known (including queued ones). Null if the match is stopped before reaching it.
    /// </summary>
    public static DateTimeOffset? WallTimeAt(this MatchItem match, TimeSpan matchTime)
    {
        var state = match.State;
        if (state.StartedAt is not { } start) return null;

        // Walk the running periods between the frozen ones until the match time is used up
        var wall = start;
        var remaining = matchTime;
        foreach (var (from, to) in Frozen(state).OrderBy(f => f.From))
        {
            if (wall + remaining <= from) return wall + remaining;
            remaining -= from - wall;
            if (to is not { } end) return null; // ended before reaching it
            wall = end;
        }
        return wall + remaining;
    }

    /// <summary>Estimated end of the match on the wall clock (the end time if it ended).</summary>
    public static DateTimeOffset? EstimatedEnd(this MatchItem match) =>
        match.State.EndedAt ?? match.WallTimeAt(match.TotalLength());

    public static MatchStatus Status(this MatchItem match, DateTimeOffset now)
    {
        var state = match.State;
        if (state.IsAbandoned) return MatchStatus.Abandoned;
        if (state.IsCertified) return MatchStatus.Certified;
        if (state.EndedAt is not null) return MatchStatus.Ended;
        if (!state.IsStarted) return MatchStatus.NotStarted;
        return match.ActivePause(now) is null ? MatchStatus.Running : MatchStatus.Paused;
    }

    /// <summary>The break running at <paramref name="now"/>, if any.</summary>
    public static MatchPause? ActivePause(this MatchItem match, DateTimeOffset now) =>
        match.State.Pauses.FirstOrDefault(p => p.StartAt <= now && now < p.EndAt);

    /// <summary>A break which was requested but has not started yet (hot seat: waits for the round end).</summary>
    public static MatchPause? QueuedPause(this MatchItem match, DateTimeOffset now) =>
        match.State.Pauses.FirstOrDefault(p => p.StartAt > now);

    /// <summary>
    /// Periods when the match time does not run: breaks, and ended periods (open while ended). They never overlap:
    /// ending truncates the running break and drops queued ones, and resuming closes the ended period.
    /// </summary>
    private static IEnumerable<(DateTimeOffset From, DateTimeOffset? To)> Frozen(MatchState state)
    {
        foreach (var pause in state.Pauses) yield return (pause.StartAt, pause.EndAt);
        foreach (var stop in state.Stops) yield return (stop.From, stop.To);
        if (state.EndedAt is { } ended) yield return (ended, null);
    }
}
