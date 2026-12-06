using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Logic;
using Gameboard.Server.Events;
using Results = Gameboard.Domain.Logic.Results;

namespace Gameboard.Server.Live;

/// <summary>Builds the views of an event for each role (see <see cref="EventView"/>).</summary>
public static class EventViews
{
    /// <summary>The address a member photo is served at.</summary>
    public static string PhotoUrl(Guid eventId, string picture) => $"/api/events/{eventId}/photos/{picture}";

    /// <summary>
    /// The view of the event's current version (a snapshot asked for, or the answer of a join). The revision is read
    /// before the event: a command saved in between makes the content newer than its version, which the push of that
    /// version then replaces, never older (a client would keep stale content under the newer version).
    /// </summary>
    /// <param name="teamId">The team of a <see cref="ViewRole.Team"/> view.</param>
    public static EventView Current(EventService events, Guid eventId, ViewRole role, Guid? teamId, DateTimeOffset now)
    {
        var revision = events.Revision(eventId);
        return Build(events.Get(eventId), revision, role, teamId, now);
    }

    /// <param name="teamId">The team of a <see cref="ViewRole.Team"/> view.</param>
    public static EventView Build(GameEvent ev, long version, ViewRole role, Guid? teamId, DateTimeOffset now)
    {
        var phase = ev.Phase(now);
        var full = role is ViewRole.Referee or ViewRole.Admin;
        var results = Results.Event(ev);
        var totals = Results.LiveTotals(ev);

        // The final results keep the totals for the reveal ("And the winner is…"); the referee knows them anyway
        var hideTotals = !full && phase == EventPhase.Finished;
        var teams = ev.ActiveTeams.Select(team => new TeamView(
            team.Id, team.Name, team.Color, team.IsApproved, team.PinHash is not null,
            team.Members.Select(member => new MemberView(member.Id, member.Name, member.IsActive, member.Picture is { } picture ? PhotoUrl(ev.Id, picture) : null, member.PhotoConsent)).ToList(),
            hideTotals ? null : totals[team.Id],
            results.MatchesWon[team.Id])).ToList();

        var numbers = ev.Matches.Select((match, index) => (match.Id, Number: index + 1)).ToDictionary(p => p.Id, p => p.Number);
        var agenda = Schedule.Compute(ev, now).Select(item => Item(ev, item, numbers, role)).ToList();
        var match = ev.CurrentMatch ?? ev.Matches.Where(m => m.IsStarted).MaxBy(m => m.State.StartedAt);

        return new EventView(
            version, now, role, role == ViewRole.Team ? teamId : null,
            ev.Id, ev.Name, ev.Description, ev.PlannedStart, phase, ev.RegistrationOpen, ev.MaxTeams, ev.RefereePinHash is not null,
            ev.FinishedAt, ev.WinnerRevealedAt, ev.ArchivedAt,
            teams,
            phase == EventPhase.Revealed ? results.Winners : null,
            agenda,
            Schedule.EstimatedEnd(ev, now),
            AgendaBreak(ev),
            match is null ? null : Match(ev, match, numbers[match.Id], results, role, teamId, now),
            full ? Referee(ev, now) : null);
    }

    /// <summary>The event's card on the games and events page.</summary>
    /// <param name="admin">
    /// Asked with the admin session: the totals are shown between the finish and the reveal too (the page is open to
    /// anyone, and the winner stays a secret until the ceremony, as on the screen).
    /// </param>
    public static EventSummary Summary(GameEvent ev, DateTimeOffset now, bool admin)
    {
        var totals = Results.LiveTotals(ev);
        var phase = ev.Phase(now);
        var hideTotals = !admin && phase == EventPhase.Finished;
        var matches = ev.Matches.ToList();
        var current = ev.CurrentMatch ?? (ev.IsRunning ? ev.NextMatch : null);
        return new EventSummary(
            ev.Id, ev.TemplateId, ev.Name, ev.Description, ev.IsActive, ev.CreatedAt, ev.PlannedStart, phase,
            ev.FinishedAt, ev.WinnerRevealedAt, ev.ArchivedAt,
            ev.ActiveTeams.Select(team => new TeamSummary(team.Id, team.Name, team.Color, hideTotals ? null : totals[team.Id])).ToList(),
            matches.Count(m => m.IsActive),
            matches.Count(m => m.IsActive && m.IsComplete),
            matches.Where(m => m.IsStarted).Min(m => m.State.StartedAt),
            current is null ? null : matches.IndexOf(current) + 1,
            matches.Count,
            ev.Teams.SelectMany(team => team.Members).Count(member => member.Picture is not null));
    }

    public static GameView Game(Game game) => new(
        game.Id, game.Name, game.Description, game.Icon,
        game.MatchLength.TotalSeconds, game.HotSeatInterval.TotalSeconds, game.SpySwapInterval.TotalSeconds,
        game.ActiveRules.Select(rule => new RuleView(rule.Id, rule.Name, rule.Description, rule.Icon, rule.Type, rule.Points,
            rule.IsPerMember, rule.Limit, rule.FirstTeamBonus, Streak(game, rule))).ToList());

    /// <summary>The streak of a streak rule; its action is one of the game's rules (<see cref="Game.Validate"/>).</summary>
    private static StreakView? Streak(Game game, ScoringRule rule) =>
        rule.Streak is { } streak ? new StreakView(streak.BaseRuleId, game.Rule(streak.BaseRuleId).Name, streak.Count, streak.WindowSeconds) : null;

    private static AgendaItemView Item(GameEvent ev, ScheduledItem scheduled, Dictionary<Guid, int> numbers, ViewRole role)
    {
        if (scheduled.Item is MatchItem match)
        {
            return new AgendaItemView(
                match.Id, AgendaKind.Match, numbers[match.Id], match.IsActive, scheduled.Status, scheduled.Start, scheduled.End,
                Game(match.Game), null, match.StartAtSchedule,
                match.StartAtSchedule && match == ev.NextMatch ? ev.ScheduledStart(match) : null,
                match.ReplayOfId,
                match.IsComplete ? Result(ev, match) : null,
                role == ViewRole.Admin ? match.Game : null);
        }
        var item = (BreakItem)scheduled.Item;
        return new AgendaItemView(
            item.Id, AgendaKind.Break, 0, item.IsActive, scheduled.Status, scheduled.Start, scheduled.End,
            null, (item.Duration + item.Adjustment).TotalSeconds, false, null, null, null, null);
    }

    private static MatchResultView Result(GameEvent ev, MatchItem match)
    {
        var result = Results.Match(ev, match);
        return match.State.IsAbandoned
            ? new MatchResultView(result.Scores, [], IsDraw: false, IsAbandoned: true)
            : new MatchResultView(result.Scores, result.Winners, result.IsDraw, IsAbandoned: false);
    }

    private static BreakView? AgendaBreak(GameEvent ev) =>
        ev.CurrentItem is BreakItem { StartedAt: { } started, EndsAt: { } ends } item
            ? new BreakView(item.Id, started, ends, (ends - started).TotalSeconds)
            : null;

    private static MatchView Match(GameEvent ev, MatchItem match, int number, EventResult results, ViewRole role, Guid? teamId, DateTimeOffset now)
    {
        var state = match.State;
        var game = match.Game;

        // Ended, certified or abandoned: the clock, rounds and spy swaps stand still
        var stopped = state.EndedAt is not null;
        var index = ev.Agenda.IndexOf(match);
        var earlier = results.Matches.Where(r => ev.Agenda.IndexOf(r.Match) < index).ToList();

        var teams = ev.ActiveTeams.Select(team => TeamMatch(
            match, team,
            before: earlier.Sum(r => r.Scores[team.Id]),
            // A team view has the breakdown of its own team only
            detailed: role != ViewRole.Team || team.Id == teamId.GetValueOrDefault(),
            stopped,
            referee: role == ViewRole.Referee)).ToList();

        var round = game.IsHotSeat && !stopped
            ? new RoundView(state.Rotations + 1, game.HotSeatInterval.TotalSeconds, Boundary(match, (state.Rotations + 1) * game.HotSeatInterval))
            : null;

        return new MatchView(
            match.Id, number, Game(game), match.Status(now),
            state.StartedAt!.Value, state.EndedAt, state.EndReason, state.CompletedAt,
            match.TotalLength().TotalSeconds, match.Elapsed(now).TotalSeconds, match.TimeLeft(now).TotalSeconds,
            stopped ? null : match.WallTimeAt(match.TotalLength()),
            state.Extensions.Any(e => e.IsOvertime),
            ev.IsTiePending(match),
            match.ActivePause(now) is { } pause ? Pause(pause) : null,
            match.QueuedPause(now) is { } queued ? Pause(queued) : null,
            round,
            teams,
            role == ViewRole.Team ? null : Log(ev, match));
    }

    /// <param name="referee">The referee's view: streak rules carry what the corrections of their action do.</param>
    private static TeamMatchView TeamMatch(MatchItem match, Team team, int before, bool detailed, bool stopped, bool referee)
    {
        var game = match.Game;
        var score = match.Score(team.Id);
        var roles = match.State.Roles[team.Id];
        var members = HotSeat.Describe(team.Members, roles, game.IsHotSeat, game.HasSpies)
            .Select(m => new MemberMatchView(m.MemberId, match.MemberScore(team.Id, m.MemberId), m.Current, m.Next))
            .ToList();
        var rules = detailed
            ? score.Rules.Select(r => new RuleScoreView(r.Rule.Id, r.Reported, r.Adjustment, r.Counted, r.Points, r.Claim, r.ClaimMatchTime?.TotalSeconds, r.IsFirst, r.Bonus,
                referee && r.Rule.Type == RuleType.Streak ? match.CountsWithout(team.Id, r.Rule) : null)).ToList()
            : null;
        return new TeamMatchView(team.Id, score.Total, before, rules, members, stopped ? null : SpySwap(match, team, roles));
    }

    /// <summary>When the spy of the team changes next, null if it does not before the end of the match.</summary>
    private static DateTimeOffset? SpySwap(MatchItem match, Team team, TeamRoles roles)
    {
        var game = match.Game;
        if (roles.SpyId is null) return null;
        TimeSpan boundary;
        if (game.IsHotSeat)
        {
            // The spy stays for a full cycle of the other members: the swap is at the end of a later round
            var rounds = HotSeat.RoundsUntilSpySwap(team.Members, roles);
            boundary = (match.State.Rotations + rounds) * game.HotSeatInterval;
        }
        else
        {
            boundary = (match.State.Rotations + 1) * game.SpySwapInterval;
        }
        return boundary < match.TotalLength() ? match.WallTimeAt(boundary) : null;
    }

    /// <summary>The wall clock time of a round boundary, the end of the match at the latest.</summary>
    private static DateTimeOffset? Boundary(MatchItem match, TimeSpan matchTime)
    {
        var total = match.TotalLength();
        return match.WallTimeAt(matchTime < total ? matchTime : total);
    }

    private static PauseView Pause(MatchPause pause) => new(pause.StartAt, pause.EndAt, (pause.EndAt - pause.StartAt).TotalSeconds);

    /// <summary>
    /// The score events: the live entries (streaks reported by hand in an earlier version are left out) and the
    /// streaks worked out from them, so the scoreboard celebrates a streak as it forms like any other score.
    /// </summary>
    private static List<ScoreEventView> Log(GameEvent ev, MatchItem match) => match.State.Log
        .Where(entry => entry.IsLive)
        .Select(entry => (Entry: entry, Rule: match.Game.Rule(entry.RuleId)))
        // Entries always belong to active rules: a started match's rules do not change
        .Where(p => p.Rule.Type is not RuleType.Streak && (p.Rule.IsCounted || p.Entry.Claim == ClaimStatus.Approved))
        .Select(p => new ScoreEventView(p.Entry.Id, p.Rule.IsCounted ? p.Entry.Time : p.Entry.DecidedAt!.Value, p.Entry.TeamId, p.Entry.MemberId, p.Rule.Points))
        .Concat(ev.ActiveTeams.SelectMany(team => match.Streaks(team.Id).Select(streak =>
            new ScoreEventView(StreakId(streak), streak.Time, team.Id, streak.MemberId, streak.Rule.Points))))
        .OrderBy(e => e.Time)
        .ToList();

    /// <summary>
    /// The id of a streak's score event, made of its rule and its first and last action: the same while the streak
    /// stands, so the scoreboard bursts it once however often the log is sent, and a new one when it formed again
    /// with another action (after a removal).
    /// </summary>
    private static Guid StreakId(StreakResult streak)
    {
        Span<byte> id = stackalloc byte[16];
        Span<byte> part = stackalloc byte[16];
        streak.Rule.Id.TryWriteBytes(id);
        foreach (var action in (ReadOnlySpan<ScoreEntry>)[streak.Actions[0], streak.Actions[^1]])
        {
            action.Id.TryWriteBytes(part);
            for (var i = 0; i < id.Length; i++) id[i] ^= part[i];
        }
        return new Guid(id);
    }

    private static RefereeView Referee(GameEvent ev, DateTimeOffset now)
    {
        var log = ev.CurrentMatch?.State.Log.Where(e => e.IsLive && e.Claim is not null).ToList() ?? [];
        var last = log.Where(e => e.DecidedAt is not null).MaxBy(e => e.DecidedAt);
        return new RefereeView(
            log.Where(e => e.Claim == ClaimStatus.Pending).OrderBy(e => e.Time).Select(Claim).ToList(),
            last is null ? null : Claim(last),
            ev.IsFinishPromptShown(now),
            ev.TeamsBlockingStart()?.Code);
    }

    private static ClaimView Claim(ScoreEntry entry) => new(entry.Id, entry.TeamId, entry.RuleId, entry.Time, entry.MatchTime.TotalSeconds, entry.Claim!.Value, entry.DecidedAt);
}
