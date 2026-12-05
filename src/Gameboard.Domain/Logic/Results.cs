using Gameboard.Domain.Events;

namespace Gameboard.Domain.Logic;

public sealed record MatchResult(MatchItem Match, IReadOnlyDictionary<Guid, int> Scores, IReadOnlyList<Guid> Winners)
{
    public bool IsDraw => Winners.Count != 1;
}

public sealed record EventResult(
    IReadOnlyDictionary<Guid, int> Totals,
    IReadOnlyDictionary<Guid, int> MatchesWon,
    IReadOnlyList<Guid> Winners,
    IReadOnlyList<MatchResult> Matches)
{
    /// <summary>Equal totals: the teams share the win.</summary>
    public bool IsShared => Winners.Count > 1;
}

public static class Results
{
    /// <summary>Scores of every active team in the match, and the winner (several on a draw).</summary>
    public static MatchResult Match(GameEvent ev, MatchItem match)
    {
        var scores = ev.ActiveTeams.ToDictionary(t => t.Id, t => match.Score(t.Id).Total);
        return new MatchResult(match, scores, Leaders(scores));
    }

    /// <summary>Certified results: active, certified matches only (abandoned and excluded ones do not count).</summary>
    public static EventResult Event(GameEvent ev)
    {
        var matches = ev.Matches.Where(m => m.IsActive && m.State.IsCertified).Select(m => Match(ev, m)).ToList();
        var totals = ev.ActiveTeams.ToDictionary(t => t.Id, t => matches.Sum(m => m.Scores[t.Id]));
        var won = ev.ActiveTeams.ToDictionary(t => t.Id, t => matches.Count(m => !m.IsDraw && m.Winners[0] == t.Id));
        return new EventResult(totals, won, Leaders(totals), matches);
    }

    /// <summary>Event totals including the provisional score of the current match (shown on the scoreboard).</summary>
    public static IReadOnlyDictionary<Guid, int> LiveTotals(GameEvent ev)
    {
        var totals = Event(ev).Totals.ToDictionary(p => p.Key, p => p.Value);
        if (ev.CurrentMatch is { } current)
        {
            foreach (var team in ev.ActiveTeams) totals[team.Id] += current.Score(team.Id).Total;
        }
        return totals;
    }

    private static IReadOnlyList<Guid> Leaders(IReadOnlyDictionary<Guid, int> scores)
    {
        if (scores.Count == 0) return [];
        var best = scores.Values.Max();
        return scores.Where(p => p.Value == best).Select(p => p.Key).ToList();
    }
}
