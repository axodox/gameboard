using Gameboard.Domain.Events;
using Gameboard.Domain.Games;

namespace Gameboard.Domain.Logic;

/// <summary>A streak a team completed: <see cref="Rule"/>'s number of its action within its time window.</summary>
/// <param name="Actions">The entries of the action which form it, oldest first.</param>
public sealed record StreakResult(ScoringRule Rule, IReadOnlyList<ScoreEntry> Actions)
{
    /// <summary>
    /// The member the streak counts for: the one who logged its first action (null when that action was counted for
    /// the team only).
    /// </summary>
    public Guid? MemberId => Actions[0].MemberId;

    /// <summary>When the streak was completed: the time of its last action.</summary>
    public DateTimeOffset Time => Actions[^1].Time;
}

/// <summary>
/// Streak rules are not reported by the teams: they are worked out from the score log, as if the entries removed with
/// the minus button had never been there.
/// </summary>
public static class StreakScoring
{
    /// <summary>The game's active streak rules.</summary>
    public static IEnumerable<ScoringRule> StreakRules(this Game game) =>
        game.ActiveRules.Where(r => r.Type == RuleType.Streak);

    /// <summary>
    /// The streaks the actions form. Each action belongs to one streak at most, the highest it can: starting from the
    /// earliest action which is not in a streak yet, the rules are tried from the largest count down, and the first one
    /// whose count of consecutive actions fits its window (in match time, the first and the last action at most
    /// <see cref="StreakDefinition.WindowSeconds"/> apart) takes them; when none fits, the next action is tried. So 4
    /// actions within the window of a quad and a double make one quad, 6 make a quad and a double.
    /// </summary>
    /// <param name="actions">The live entries of one action, oldest first.</param>
    /// <param name="rules">The streak rules of that action.</param>
    public static IReadOnlyList<StreakResult> Form(IReadOnlyList<ScoreEntry> actions, IEnumerable<ScoringRule> rules)
    {
        // Equal counts: the streak which pays more first, then the game's order of the rules (a stable sort)
        var candidates = rules.OrderByDescending(r => r.Streak!.Count).ThenByDescending(r => r.Points).ToList();
        var formed = new List<StreakResult>();
        var start = 0;
        while (start < actions.Count)
        {
            // A streak whose limit is reached earns nothing more, so its actions are left to the other streaks
            var rule = candidates.FirstOrDefault(r => Fits(actions, start, r.Streak!) && !LimitReached(r, formed));
            if (rule is null)
            {
                start++;
                continue;
            }
            var count = rule.Streak!.Count;
            formed.Add(new StreakResult(rule, actions.Skip(start).Take(count).ToList()));
            start += count;
        }
        return formed;
    }

    /// <summary>
    /// The team's streaks in the match, from its live entries. A correction of the action by the referee which takes
    /// some off takes off the latest ones, like the minus button; one which adds some cannot form a streak, as the
    /// referee's count has no times.
    /// </summary>
    public static IReadOnlyList<StreakResult> Streaks(this MatchItem match, Guid teamId) =>
        match.Game.StreakRules()
            .GroupBy(r => r.Streak!.BaseRuleId)
            .SelectMany(rules =>
            {
                var actions = match.Entries(teamId, rules.Key).ToList();
                var takenOff = Math.Max(0, -match.State.Adjustment(teamId, rules.Key));
                return Form(actions.Take(actions.Count - takenOff).ToList(), rules);
            })
            .ToList();

    /// <summary>
    /// For the certification: the number of <paramref name="rule"/>'s streaks the team keeps when the referee takes off
    /// the last 0, 1, 2, … entries of its action (the index is the number taken off, up to all of them).
    /// </summary>
    public static IReadOnlyList<int> CountsWithout(this MatchItem match, Guid teamId, ScoringRule rule)
    {
        var baseRuleId = rule.Streak!.BaseRuleId;
        var rules = match.Game.StreakRules().Where(r => r.Streak!.BaseRuleId == baseRuleId).ToList();
        var actions = match.Entries(teamId, baseRuleId).ToList();
        return Enumerable.Range(0, actions.Count + 1)
            .Select(takenOff => Form(actions.Take(actions.Count - takenOff).ToList(), rules).Count(s => s.Rule == rule))
            .ToList();
    }

    private static bool Fits(IReadOnlyList<ScoreEntry> actions, int start, StreakDefinition streak)
    {
        var last = start + streak.Count - 1;
        return last < actions.Count
            && actions[last].MatchTime - actions[start].MatchTime <= TimeSpan.FromSeconds(streak.WindowSeconds);
    }

    private static bool LimitReached(ScoringRule rule, List<StreakResult> formed) =>
        rule.Limit is { } limit && formed.Count(s => s.Rule == rule) >= limit;
}
