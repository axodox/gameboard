using Gameboard.Domain.Events;
using Gameboard.Domain.Games;

namespace Gameboard.Domain.Logic;

/// <summary>One rule's line in a team's match breakdown.</summary>
public sealed record RuleScore(
    ScoringRule Rule,
    int Reported,
    int Adjustment,
    int Counted,
    int Points,
    ClaimStatus? Claim,
    TimeSpan? ClaimMatchTime,
    bool IsFirst,
    int Bonus);

public sealed record TeamMatchScore(Guid TeamId, int Total, IReadOnlyList<RuleScore> Rules);

public static class Scoring
{
    /// <summary>Live (reported) entries of a team for a rule, oldest first.</summary>
    public static IEnumerable<ScoreEntry> Entries(this MatchItem match, Guid teamId, Guid ruleId) =>
        match.State.Log.Where(e => e.IsLive && e.TeamId == teamId && e.RuleId == ruleId).OrderBy(e => e.Time);

    /// <summary>Number of reported instances of a counted rule (before adjustments).</summary>
    public static int ReportedCount(this MatchItem match, Guid teamId, Guid ruleId) =>
        match.Entries(teamId, ruleId).Count();

    /// <summary>
    /// The team's current claim of an objective: its latest report (a rejected one is replaced by a new report), none
    /// when the team cancelled it.
    /// </summary>
    public static ScoreEntry? CurrentClaim(this MatchItem match, Guid teamId, Guid ruleId) =>
        match.State.Log.Where(e => e.TeamId == teamId && e.RuleId == ruleId).OrderBy(e => e.Time).LastOrDefault() is { IsLive: true } claim
            ? claim
            : null;

    /// <summary>The earliest approved claim of the rule, which earns the first team bonus.</summary>
    public static ScoreEntry? FirstClaim(this MatchItem match, Guid ruleId) =>
        match.State.Log
            .Where(e => e.IsLive && e.RuleId == ruleId && e.Claim == ClaimStatus.Approved)
            .MinBy(e => e.Time);

    public static TeamMatchScore Score(this MatchItem match, Guid teamId)
    {
        var lines = new List<RuleScore>();
        var streaks = match.Streaks(teamId);
        foreach (var rule in match.Game.ActiveRules)
        {
            if (rule.Type == RuleType.Streak)
            {
                // Worked out from the log: entries and corrections of the streak itself (made before streaks were
                // counted automatically) are ignored
                var count = streaks.Count(s => s.Rule == rule);
                lines.Add(new RuleScore(rule, count, 0, count, count * rule.Points, null, null, false, 0));
            }
            else if (rule.IsClaimed)
            {
                var claim = match.CurrentClaim(teamId, rule.Id);
                var approved = claim?.Claim == ClaimStatus.Approved;
                var isFirst = approved && rule.FirstTeamBonus is not null && match.FirstClaim(rule.Id) == claim;
                var bonus = isFirst ? rule.FirstTeamBonus!.Value : 0;
                lines.Add(new RuleScore(rule, approved ? 1 : 0, 0, approved ? 1 : 0, (approved ? rule.Points : 0) + bonus,
                    claim?.Claim, claim?.MatchTime, isFirst, bonus));
            }
            else
            {
                var reported = match.ReportedCount(teamId, rule.Id);
                var adjustment = match.State.Adjustment(teamId, rule.Id);
                var counted = Math.Max(0, reported + adjustment);
                if (rule.Limit is { } limit) counted = Math.Min(counted, limit);
                lines.Add(new RuleScore(rule, reported, adjustment, counted, counted * rule.Points, null, null, false, 0));
            }
        }
        return new TeamMatchScore(teamId, lines.Sum(l => l.Points), lines);
    }

    /// <summary>
    /// Member score of the match (information only): the points of entries attributed to the member, and the streaks
    /// the member started. Only per member rules attribute entries, and objectives count once approved.
    /// </summary>
    public static int MemberScore(this MatchItem match, Guid teamId, Guid memberId)
    {
        var total = match.Streaks(teamId).Where(s => s.MemberId == memberId).Sum(s => s.Rule.Points);
        foreach (var entry in match.State.Log.Where(e => e.IsLive && e.TeamId == teamId && e.MemberId == memberId))
        {
            var rule = match.Game.Rule(entry.RuleId);
            if (rule.Type == RuleType.Streak || (rule.IsClaimed && entry.Claim != ClaimStatus.Approved)) continue;
            total += rule.Points;
        }
        return total;
    }

    /// <summary>Every team has an approved game ending objective (only for games which have one).</summary>
    public static bool AllTeamsFinished(this MatchItem match, IEnumerable<Guid> teamIds)
    {
        var finishRules = match.Game.ActiveRules.Where(r => r.Type == RuleType.Finish).Select(r => r.Id).ToHashSet();
        if (finishRules.Count == 0) return false;
        var teams = teamIds.ToList();
        return teams.Count > 0 && teams.All(team => match.State.Log.Any(e =>
            e.IsLive && e.TeamId == team && finishRules.Contains(e.RuleId) && e.Claim == ClaimStatus.Approved));
    }
}
