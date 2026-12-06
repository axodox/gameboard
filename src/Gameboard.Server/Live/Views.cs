using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Logic;

namespace Gameboard.Server.Live;

/// <summary>Who a view is shaped for.</summary>
public enum ViewRole
{
    /// <summary>The big screen, and anyone without a session (the team join page): public information only.</summary>
    Screen,

    /// <summary>A team phone: its own report in detail, the other teams' totals.</summary>
    Team,

    /// <summary>The referee phone: everything, with the claims to decide and the prompts.</summary>
    Referee,

    /// <summary>The organizer's manage page: the referee's view with the full game copies of the agenda.</summary>
    Admin
}

/// <summary>
/// Everything a client shows about an event, computed at <see cref="ServerTime"/>. Clients count down from it
/// (times left, round ends) until the next view arrives. Durations are in seconds.
/// </summary>
/// <param name="Version">The revision of the event (<see cref="Events.EventService.Revision"/>): a client keeps the view with the highest one.</param>
/// <param name="TeamId">The team of a team view.</param>
/// <param name="Winners">The event winners (several on a shared win), once the winner is revealed.</param>
/// <param name="Break">The agenda break which is running (not a break during a match, see <see cref="MatchView.Pause"/>).</param>
/// <param name="Match">The current match, or after it the last one played (the match end and break screens).</param>
/// <param name="Referee">Referee and admin views only.</param>
public sealed record EventView(
    long Version,
    DateTimeOffset ServerTime,
    ViewRole Role,
    Guid? TeamId,
    Guid Id,
    string Name,
    string Description,
    DateTimeOffset PlannedStart,
    EventPhase Phase,
    bool RegistrationOpen,
    int MaxTeams,
    bool IsRefereePinSet,
    DateTimeOffset? FinishedAt,
    DateTimeOffset? WinnerRevealedAt,
    DateTimeOffset? ArchivedAt,
    IReadOnlyList<TeamView> Teams,
    IReadOnlyList<Guid>? Winners,
    IReadOnlyList<AgendaItemView> Agenda,
    DateTimeOffset EstimatedEnd,
    BreakView? Break,
    MatchView? Match,
    RefereeView? Referee);

/// <param name="Total">The event total including the current match, null on the final results until the winner is revealed (screen and team views).</param>
/// <param name="MatchesWon">Certified matches won (a draw is won by nobody).</param>
public sealed record TeamView(
    Guid Id,
    string Name,
    string Color,
    bool IsApproved,
    bool IsPinSet,
    IReadOnlyList<MemberView> Members,
    int? Total,
    int MatchesWon);

/// <param name="Photo">The address of the photo, null without one (the client shows the initials).</param>
/// <param name="PhotoConsent">The member accepted the photo consent note (the team edit screen sends it back unchanged).</param>
public sealed record MemberView(Guid Id, string Name, bool IsActive, string? Photo, bool PhotoConsent);

public enum AgendaKind
{
    Match,
    Break
}

/// <summary>An agenda item with its actual or estimated times.</summary>
/// <param name="Number">Matches are numbered in agenda order ("Match 2"), breaks have 0.</param>
/// <param name="Game">Matches: the match's copy of the game.</param>
/// <param name="BreakSeconds">Breaks: the length, with the referee's changes.</param>
/// <param name="ScheduledStart">The next match when it is set to start at schedule: when it will start (null until the break before it started).</param>
/// <param name="Result">Certified or abandoned matches.</param>
/// <param name="Source">Admin views: the full game copy, for "Edit rules".</param>
public sealed record AgendaItemView(
    Guid Id,
    AgendaKind Kind,
    int Number,
    bool IsActive,
    ItemStatus Status,
    DateTimeOffset Start,
    DateTimeOffset End,
    GameView? Game,
    double? BreakSeconds,
    bool StartAtSchedule,
    DateTimeOffset? ScheduledStart,
    Guid? ReplayOfId,
    MatchResultView? Result,
    Game? Source);

/// <param name="Rules">The active rules.</param>
public sealed record GameView(
    Guid Id,
    string Name,
    string Description,
    string Icon,
    double MatchSeconds,
    double HotSeatSeconds,
    double SpySwapSeconds,
    IReadOnlyList<RuleView> Rules);

/// <param name="Streak">Streak rules: when the team earns it, so the phones and the referee can say it.</param>
public sealed record RuleView(
    Guid Id,
    string Name,
    string Description,
    string Icon,
    RuleType Type,
    int Points,
    bool IsPerMember,
    int? Limit,
    int? FirstTeamBonus,
    StreakView? Streak);

/// <summary>A streak: <paramref name="Count"/> × the positive action <paramref name="Action"/> within <paramref name="WindowSeconds"/>.</summary>
/// <param name="ActionId">The rule of the action counted, whose corrections the streak follows.</param>
/// <param name="Action">The name of the action counted (it may be switched off meanwhile, so it is not looked up in the active rules).</param>
public sealed record StreakView(Guid ActionId, string Action, int Count, int WindowSeconds);

/// <param name="Scores">Team → match score (an abandoned match counts for nobody, its scores are kept for history).</param>
/// <param name="Winners">The winner, or several teams on a draw.</param>
public sealed record MatchResultView(IReadOnlyDictionary<Guid, int> Scores, IReadOnlyList<Guid> Winners, bool IsDraw, bool IsAbandoned);

public sealed record BreakView(Guid ItemId, DateTimeOffset StartedAt, DateTimeOffset EndsAt, double Seconds);

/// <summary>The current (or last played) match.</summary>
/// <param name="EndsAt">While the match time runs: the estimated end on the wall clock (counting the known breaks).</param>
/// <param name="IsOvertime">Time was added to break a tie.</param>
/// <param name="IsTiePending">The time ran out with equal scores: the referee adds overtime or accepts the draw.</param>
/// <param name="Pause">A break during the match which is running.</param>
/// <param name="QueuedPause">A break which waits for the end of the hot seat round.</param>
/// <param name="Round">Hot seat games, until the match ends.</param>
/// <param name="Log">Screen and referee views: the score events, for the scoreboard effects.</param>
public sealed record MatchView(
    Guid ItemId,
    int Number,
    GameView Game,
    MatchStatus Status,
    DateTimeOffset StartedAt,
    DateTimeOffset? EndedAt,
    EndReason? EndReason,
    DateTimeOffset? CompletedAt,
    double LengthSeconds,
    double ElapsedSeconds,
    double TimeLeftSeconds,
    DateTimeOffset? EndsAt,
    bool IsOvertime,
    bool IsTiePending,
    PauseView? Pause,
    PauseView? QueuedPause,
    RoundView? Round,
    IReadOnlyList<TeamMatchView> Teams,
    IReadOnlyList<ScoreEventView>? Log);

public sealed record PauseView(DateTimeOffset StartAt, DateTimeOffset EndAt, double Seconds);

/// <param name="Number">The hot seat round, from 1.</param>
public sealed record RoundView(int Number, double Seconds, DateTimeOffset? EndsAt);

/// <param name="Before">The team's event total before this match (certified matches before it).</param>
/// <param name="Rules">The breakdown per active rule; in a team view only for its own team.</param>
/// <param name="SpySwapAt">When the spy changes next, while the match runs (null without spies or a next swap).</param>
public sealed record TeamMatchView(
    Guid TeamId,
    int Total,
    int Before,
    IReadOnlyList<RuleScoreView>? Rules,
    IReadOnlyList<MemberMatchView> Members,
    DateTimeOffset? SpySwapAt);

/// <param name="Score">Points of the member's attributed entries (information only, the scoreboard hides zero and negative ones).</param>
/// <param name="Role">Hot seat and spy role in the current round.</param>
/// <param name="Next">Role in the next round (hot seat).</param>
public sealed record MemberMatchView(Guid MemberId, int Score, CurrentRole Role, NextRole Next);

/// <param name="Reported">The team's count (objectives: 1 once approved).</param>
/// <param name="Adjustment">The referee's correction at certification.</param>
/// <param name="Counted">What counts: reported + adjustment, within the limit.</param>
/// <param name="Claim">Objectives: the state of the team's report, null without one.</param>
/// <param name="ClaimMatchSeconds">Objectives: when the team reported it, in match time.</param>
/// <param name="StreakCounts">
/// Streak rules in the referee view: the streaks the team keeps when the referee's correction takes off the last 0, 1,
/// 2, … entries of its action (the index is the number taken off), so the certification shows what a correction does.
/// </param>
public sealed record RuleScoreView(
    Guid RuleId,
    int Reported,
    int Adjustment,
    int Counted,
    int Points,
    ClaimStatus? Claim,
    double? ClaimMatchSeconds,
    bool IsFirst,
    int Bonus,
    IReadOnlyList<int>? StreakCounts = null);

/// <summary>
/// A score event of the match: a counted entry, an approved objective (at the time of the decision), or a streak (when
/// its last action was logged, for the member who started it).
/// </summary>
public sealed record ScoreEventView(Guid Id, DateTimeOffset Time, Guid TeamId, Guid? MemberId, int Points);

/// <param name="Claims">Objective reports waiting for a decision, oldest first.</param>
/// <param name="LastDecision">The most recent decision of the current match, which can be undone.</param>
/// <param name="IsFinishPromptShown">Every team finished: "End the match now?".</param>
/// <param name="StartBlockedBy">Why the first match cannot start yet (<c>teams.notEnough</c>, <c>teams.notApproved</c>, <c>teams.noMembers</c>).</param>
public sealed record RefereeView(
    IReadOnlyList<ClaimView> Claims,
    ClaimView? LastDecision,
    bool IsFinishPromptShown,
    string? StartBlockedBy);

/// <param name="Time">When the team reported it (wall clock).</param>
/// <param name="MatchSeconds">When the team reported it, in match time ("at 17:13 match time").</param>
public sealed record ClaimView(Guid EntryId, Guid TeamId, Guid RuleId, DateTimeOffset Time, double MatchSeconds, ClaimStatus Status, DateTimeOffset? DecidedAt);

/// <summary>An event on the games and events page.</summary>
/// <param name="StartedAt">When the first match started, null before.</param>
/// <param name="CurrentMatch">The agenda number of the match which runs (or waits for its certification), or once the event started, of the next match; null otherwise.</param>
/// <param name="AgendaMatches">The matches on the agenda, excluded ones too (the numbers of <paramref name="CurrentMatch"/> count them).</param>
/// <param name="PhotoCount">The member photos the event keeps (archiving deletes them).</param>
public sealed record EventSummary(
    Guid Id,
    Guid? TemplateId,
    string Name,
    string Description,
    bool IsActive,
    DateTimeOffset CreatedAt,
    DateTimeOffset PlannedStart,
    EventPhase Phase,
    DateTimeOffset? FinishedAt,
    DateTimeOffset? WinnerRevealedAt,
    DateTimeOffset? ArchivedAt,
    IReadOnlyList<TeamSummary> Teams,
    int MatchCount,
    int MatchesPlayed,
    DateTimeOffset? StartedAt,
    int? CurrentMatch,
    int AgendaMatches,
    int PhotoCount);

/// <param name="Total">The event total (including the current match); null between the finish and the reveal unless the admin asks.</param>
public sealed record TeamSummary(Guid Id, string Name, string Color, int? Total);

/// <summary>The answer to joining the live updates: the first view, or why it was refused.</summary>
/// <param name="Error">A session code (<c>session.required</c>, <c>session.revoked</c>, …), <c>event.notFound</c> or <c>request.invalid</c>.</param>
public sealed record JoinResult(EventView? View, string? Error);
