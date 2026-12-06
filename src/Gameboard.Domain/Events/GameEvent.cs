using System.Text.Json;
using Gameboard.Domain.Games;
using Gameboard.Domain.Logic;

namespace Gameboard.Domain.Events;

public enum EventPhase
{
    /// <summary>No match has started yet: teams join, the referee approves them.</summary>
    BeforeEvent,
    MatchRunning,

    /// <summary>A break during a match.</summary>
    MatchPaused,

    /// <summary>The match ended, waiting for the referee to certify it.</summary>
    MatchEnded,
    Break,

    /// <summary>The previous item is done, the next match waits for the referee ("Starting soon").</summary>
    WaitingForMatch,
    AllPlayed,
    Finished,
    Revealed
}

/// <summary>A started event: teams, agenda and the state of every match. All commands validate the event phase.</summary>
public sealed class GameEvent
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public bool IsActive { get; set; } = true;
    public Guid? TemplateId { get; set; }
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public DateTimeOffset PlannedStart { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? FinishedAt { get; set; }
    public DateTimeOffset? WinnerRevealedAt { get; set; }
    public DateTimeOffset? ArchivedAt { get; set; }
    public int MaxTeams { get; set; } = 2;

    /// <summary>Null until the first phone opening the referee link sets it (or after the organizer reset it).</summary>
    public string? RefereePinHash { get; set; }

    /// <summary>The one signed in referee phone, null when none is (a PIN reset signs it out).</summary>
    public Guid? RefereeSessionId { get; set; }

    public List<Team> Teams { get; set; } = [];
    public List<AgendaItem> Agenda { get; set; } = [];

    // ----- Queries -----

    public IEnumerable<Team> ActiveTeams => Teams.Where(t => t.IsActive);
    public IEnumerable<MatchItem> Matches => Agenda.OfType<MatchItem>();
    public bool AnyMatchStarted => Matches.Any(m => m.IsStarted);
    public bool RegistrationOpen => !AnyMatchStarted && FinishedAt is null && ArchivedAt is null;

    /// <summary>A match has started and the event is not finished yet.</summary>
    public bool IsRunning => AnyMatchStarted && FinishedAt is null;

    public Team Team(Guid id) =>
        Teams.FirstOrDefault(t => t.Id == id && t.IsActive) ?? throw new DomainException("team.notFound", "No such team.");

    public AgendaItem Item(Guid id) =>
        Agenda.FirstOrDefault(i => i.Id == id) ?? throw new DomainException("agenda.notFound", "No such agenda item.");

    /// <summary>The first item which is not complete (excluded matches are always complete).</summary>
    public AgendaItem? CurrentItem => Agenda.FirstOrDefault(i => !i.IsComplete);

    /// <summary>The match which started and is not certified or abandoned yet.</summary>
    public MatchItem? CurrentMatch => CurrentItem is MatchItem { IsStarted: true } match ? match : null;

    /// <summary>The next match to start (the referee's "Start now" / "Start at schedule").</summary>
    public MatchItem? NextMatch => CurrentMatch is null
        ? Agenda.Where(i => !i.IsComplete).OfType<MatchItem>().FirstOrDefault()
        : null;

    public EventPhase Phase(DateTimeOffset now)
    {
        if (WinnerRevealedAt is not null) return EventPhase.Revealed;
        if (FinishedAt is not null) return EventPhase.Finished;
        if (CurrentItem is not MatchItem match)
        {
            // A break after a match starts as soon as the match completes, so a break which has not started is a leading one
            return CurrentItem switch
            {
                null => EventPhase.AllPlayed,
                { IsStarted: true } => EventPhase.Break,
                _ => EventPhase.BeforeEvent
            };
        }
        return match.Status(now) switch
        {
            MatchStatus.Running => EventPhase.MatchRunning,
            MatchStatus.Paused => EventPhase.MatchPaused,
            MatchStatus.Ended => EventPhase.MatchEnded,
            _ => AnyMatchStarted ? EventPhase.WaitingForMatch : EventPhase.BeforeEvent
        };
    }

    /// <summary>The time ran out with equal scores: the referee adds overtime or accepts the draw.</summary>
    public bool IsTiePending(MatchItem match) =>
        match.State.IsEnded && match.State.EndReason == EndReason.TimeUp && IsTied(match);

    public bool IsTied(MatchItem match)
    {
        var scores = ActiveTeams.Select(t => match.Score(t.Id).Total).ToList();
        return scores.Count > 1 && scores.Count(s => s == scores.Max()) > 1;
    }

    /// <summary>Every team finished the game: the referee is asked to end the match.</summary>
    public bool IsFinishPromptShown(DateTimeOffset now) =>
        CurrentMatch is { } match && match.Status(now) is MatchStatus.Running or MatchStatus.Paused
        && !match.State.FinishPromptDismissed && match.AllTeamsFinished(ActiveTeams.Select(t => t.Id));

    // ----- Teams -----

    public Team CreateTeam(string name, string color, string? pinHash)
    {
        if (!RegistrationOpen) throw new DomainException("registration.closed", "Registration is closed.");
        if (ActiveTeams.Count() >= MaxTeams) throw new DomainException("registration.full", "All team slots are taken.");
        name = Guard.Name(name, "team.nameRequired", "The team needs a name.");
        if (ActiveTeams.Any(t => string.Equals(t.Name, name, StringComparison.CurrentCultureIgnoreCase)))
            throw new DomainException("team.nameTaken", "Another team has this name.");
        // A color of the preset list (#RRGGBB): the effects are drawn in it
        if (color.Length != 7 || color[0] != '#' || !color.Skip(1).All(char.IsAsciiHexDigit))
            throw new DomainException("team.colorInvalid", "Pick one of the team colors.");
        if (ActiveTeams.Any(t => string.Equals(t.Color, color, StringComparison.OrdinalIgnoreCase)))
            throw new DomainException("team.colorTaken", "Another team has this color.");

        var team = new Team { Name = name, Color = color, PinHash = pinHash };
        Teams.Add(team);
        return team;
    }

    public void ApproveTeam(Guid teamId, bool approved)
    {
        if (!RegistrationOpen) throw new DomainException("registration.closed", "Teams can only be approved before the first match.");
        Team(teamId).IsApproved = approved;
    }

    /// <summary>The referee removes a team before the first match (only teams which are not approved).</summary>
    public void RemoveTeam(Guid teamId)
    {
        if (!RegistrationOpen) throw new DomainException("registration.closed", "Teams can only be removed before the first match.");
        var team = Team(teamId);
        if (team.IsApproved) throw new DomainException("team.approved", "Withdraw the approval first.");
        team.IsActive = false;
    }

    /// <param name="id">The id the phone chose for the member (so it can refer to it before the answer arrives), or a new one.</param>
    public Member AddMember(Guid teamId, string name, string? picture = null, bool photoConsent = false, Guid? id = null)
    {
        EnsureNotFinished();
        name = Guard.Name(name, "member.nameRequired", "The member needs a name.");
        Guard.PhotoConsent(picture, photoConsent);
        var team = Team(teamId);
        if (id is { } taken && Teams.SelectMany(t => t.Members).Any(m => m.Id == taken))
            throw new DomainException("member.idTaken", "Another member has this id.");
        var member = new Member { Id = id ?? Guid.NewGuid(), Name = name, Picture = picture, PhotoConsent = photoConsent };
        team.Members.Add(member);
        return member;
    }

    /// <summary>
    /// Checks that the team lists a member, after the team setup or edit screen saved its members (which it does all
    /// at once).
    /// </summary>
    public void CheckMembers(Guid teamId)
    {
        if (Team(teamId).Members.Count == 0) throw new DomainException("team.noMembers", "Add at least one member.");
    }

    /// <summary>Names and photos can be changed until the first match starts.</summary>
    public void UpdateMember(Guid teamId, Guid memberId, string name, string? picture, bool photoConsent)
    {
        if (!RegistrationOpen) throw new DomainException("member.locked", "Members can only be edited before the first match.");
        name = Guard.Name(name, "member.nameRequired", "The member needs a name.");
        Guard.PhotoConsent(picture, photoConsent);
        var member = Team(teamId).Member(memberId);
        member.Name = name;
        member.Picture = picture;
        member.PhotoConsent = photoConsent;
    }

    /// <summary>Before the first match members can be deleted, later only switched off.</summary>
    public void DeleteMember(Guid teamId, Guid memberId)
    {
        if (!RegistrationOpen) throw new DomainException("member.locked", "Members can only be switched off once the event started.");
        var team = Team(teamId);
        team.Members.Remove(team.Member(memberId));
    }

    public void SetMemberActive(Guid teamId, Guid memberId, bool active)
    {
        EnsureNotFinished();
        Team(teamId).Member(memberId).IsActive = active;
    }

    public void ReorderMembers(Guid teamId, IReadOnlyList<Guid> order, DateTimeOffset now)
    {
        EnsureNotFinished();
        if (CurrentMatch is { } match && match.Status(now) is MatchStatus.Running or MatchStatus.Paused)
            throw new DomainException("member.orderLocked", "The hot seat order cannot change while a match is running.");
        var team = Team(teamId);
        if (order.Count != team.Members.Count || order.Distinct().Count() != order.Count || order.Any(id => team.Members.All(m => m.Id != id)))
            throw new DomainException("member.orderInvalid", "The new order must list every member once.");
        team.Members = order.Select(team.Member).ToList();
    }

    // ----- Starting matches -----

    public void StartMatch(DateTimeOffset now)
    {
        EnsureNotFinished();
        var match = NextMatch ?? throw new DomainException("match.noneToStart", CurrentMatch is null ? "No match left to start." : "A match is in progress.");
        EnsureCanStart();
        StartAt(match, now);
    }

    /// <summary>"Start at HH:MM": the next match starts on its own at its computed time.</summary>
    public void SetStartAtSchedule(bool on, DateTimeOffset now)
    {
        EnsureNotFinished();
        var match = NextMatch ?? throw new DomainException("match.noneToStart", "No match left to start.");
        if (on) EnsureCanStart();
        match.StartAtSchedule = on;
        // A time which has passed starts the match now: started at that time, the teams would have lost playing time
        if (on && ScheduledStart(match) is { } due && due <= now) StartAt(match, now);
        Advance(now);
    }

    /// <summary>When the next match starts if it is set to start at schedule.</summary>
    public DateTimeOffset? ScheduledStart(MatchItem match)
    {
        // A break ends at its planned end while it runs (null before it starts), anything else when it completes
        return Previous(match) switch
        {
            null => PlannedStart,
            BreakItem item => item.EndsAt,
            var item => item.CompletedAt
        };
    }

    /// <summary>The agenda item before <paramref name="item"/>, which starts the timing of the item.</summary>
    private AgendaItem? Previous(AgendaItem item)
    {
        var index = Agenda.IndexOf(item);
        return index > 0 ? Agenda[index - 1] : null;
    }

    private void EnsureCanStart()
    {
        if (TeamsBlockingStart() is { } error) throw error;
    }

    /// <summary>
    /// The first match needs at least two teams, all of them approved and with a member who plays. Null when nothing
    /// blocks the start.
    /// </summary>
    public DomainException? TeamsBlockingStart()
    {
        if (AnyMatchStarted) return null;
        var teams = ActiveTeams.ToList();
        if (teams.Count < 2) return new DomainException("teams.notEnough", "At least two teams must join.");
        if (teams.Any(t => !t.IsApproved)) return new DomainException("teams.notApproved", "Approve every team first.");
        if (teams.Any(t => !t.Members.Any(m => m.IsActive))) return new DomainException("teams.noMembers", "Every team needs a member who plays.");
        return null;
    }

    private void StartAt(MatchItem match, DateTimeOffset at)
    {
        // Breaks before the match end now (or are skipped)
        foreach (var item in Agenda.TakeWhile(i => i != match).Where(i => !i.IsComplete).OfType<BreakItem>())
        {
            item.StartedAt ??= at;
            item.EndedAt = at;
        }
        match.State.StartedAt = at;
        match.State.Roles = ActiveTeams.ToDictionary(t => t.Id, t => HotSeat.Initial(t.Members, match.Game.IsHotSeat, match.Game.HasSpies));
    }

    // ----- During the match -----

    public void ChangeTime(TimeSpan amount, DateTimeOffset now)
    {
        var match = RunningMatch(now);
        Guard.TimeChange(amount);
        var left = match.TimeLeft(now);
        if (amount < -left) amount = -left;
        match.State.Extensions.Add(new TimeExtension { At = now, Amount = amount });
        Advance(now);
    }

    /// <summary>A break during the match. In hot seat games it starts when the current round ends.</summary>
    public MatchPause RequestBreak(TimeSpan duration, DateTimeOffset now)
    {
        var match = RunningMatch(now);
        if (match.State.Pauses.Any(p => p.EndAt > now)) throw new DomainException("break.exists", "A break is already running or queued.");
        Guard.BreakDuration(duration);

        var start = now;
        if (match.Game.IsHotSeat)
        {
            var interval = match.Game.HotSeatInterval;
            var elapsed = match.Elapsed(now);
            var roundEnd = TimeSpan.FromTicks((elapsed.Ticks + interval.Ticks - 1) / interval.Ticks * interval.Ticks);
            if (roundEnd > match.TotalLength()) roundEnd = match.TotalLength();
            start = match.WallTimeAt(roundEnd) ?? now;
        }
        var pause = new MatchPause { RequestedAt = now, StartAt = start, Duration = duration };
        match.State.Pauses.Add(pause);
        return pause;
    }

    public void CancelBreak(DateTimeOffset now)
    {
        var match = CurrentMatch ?? throw new DomainException("match.notRunning", "No match is running.");
        var queued = match.QueuedPause(now) ?? throw new DomainException("break.notQueued", "There is no queued break.");
        match.State.Pauses.Remove(queued);
    }

    /// <summary>Changes the running break (during a match, or on the agenda) by <paramref name="amount"/>.</summary>
    public void AdjustBreak(TimeSpan amount, DateTimeOffset now)
    {
        Guard.TimeChange(amount);
        if (CurrentMatch is { } match && match.ActivePause(now) is { } pause)
        {
            var end = pause.EndAt + amount;
            pause.Duration = (end < now ? now : end) - pause.StartAt;
            pause.EndedAt = null;
        }
        else if (CurrentItem is BreakItem { IsStarted: true } item)
        {
            var end = item.EndsAt!.Value + amount;
            if (end < now) end = now;
            item.Adjustment = end - item.StartedAt!.Value - item.Duration;
        }
        else
        {
            throw new DomainException("break.notRunning", "No break is running.");
        }
        Advance(now);
    }

    public void EndMatch(EndReason reason, DateTimeOffset now)
    {
        var match = RunningMatch(now);
        StopAt(match, now, reason);
    }

    /// <summary>Undo an end before certification. After a timeout it needs more time (overtime when tied).</summary>
    public void ResumeMatch(TimeSpan addTime, DateTimeOffset now)
    {
        var match = CurrentMatch ?? throw new DomainException("match.notEnded", "No match to resume.");
        var state = match.State;
        if (!state.IsEnded) throw new DomainException("match.notEnded", "The match has not ended.");
        if (addTime < TimeSpan.Zero) throw new DomainException("match.resumeTime", "Resuming cannot remove time.");
        Guard.TimeChange(addTime);
        var timedOut = state.EndReason == EndReason.TimeUp || match.TimeLeft(now) <= TimeSpan.Zero;
        if (timedOut && addTime <= TimeSpan.Zero) throw new DomainException("match.resumeNeedsTime", "The time ran out, add time to resume.");

        var tied = IsTied(match);
        state.Stops.Add(new StopInterval { From = state.EndedAt!.Value, To = now });
        state.EndedAt = null;
        state.EndReason = null;
        if (addTime > TimeSpan.Zero)
            state.Extensions.Add(new TimeExtension { At = now, Amount = addTime, IsOvertime = timedOut && tied });
    }

    public void AbandonMatch(DateTimeOffset now)
    {
        var match = CurrentMatch ?? throw new DomainException("match.notEnded", "No match to abandon.");
        if (!match.State.IsEnded) throw new DomainException("match.notEnded", "End the match first.");
        match.State.AbandonedAt = now;
        Advance(now);
    }

    public void Certify(IReadOnlyDictionary<Guid, Dictionary<Guid, int>> adjustments, DateTimeOffset now)
    {
        var match = CurrentMatch ?? throw new DomainException("match.notEnded", "No match to certify.");
        if (!match.State.IsEnded) throw new DomainException("match.notEnded", "End the match first.");
        if (match.State.Log.Any(e => e.IsLive && e.Claim == ClaimStatus.Pending))
            throw new DomainException("claims.pending", "Approve or reject every objective first.");

        var clean = new Dictionary<Guid, Dictionary<Guid, int>>();
        foreach (var (teamId, rules) in adjustments)
        {
            Team(teamId);
            foreach (var (ruleId, value) in rules)
            {
                var rule = match.Game.Rule(ruleId);
                if (!rule.IsCounted) throw new DomainException("adjust.objective", "Objectives are decided by approving or rejecting them.");
                if (rule.Type == RuleType.Streak) throw new DomainException("adjust.streak", "Streaks follow the corrections of their action.");
                if (value == 0) continue;
                if (match.ReportedCount(teamId, ruleId) + value < 0) throw new DomainException("adjust.negative", "A count cannot go below zero.");
                (clean.TryGetValue(teamId, out var map) ? map : clean[teamId] = [])[ruleId] = value;
            }
        }
        match.State.Adjustments = clean;
        match.State.CertifiedAt = now;
        Advance(now);
    }

    public void DismissFinishPrompt()
    {
        var match = CurrentMatch ?? throw new DomainException("match.notRunning", "No match is running.");
        match.State.FinishPromptDismissed = true;
    }

    // ----- Scoring -----

    // The phone's scoring commands name the match they were made in (matchId): a command it queued while offline
    // must not land in the next match (see PhoneMatch).

    /// <summary>Adds an instance of a counted rule. Returns false if this entry was already received.</summary>
    public bool AddScore(Guid matchId, Guid entryId, Guid teamId, Guid ruleId, Guid? memberId, DateTimeOffset now)
    {
        if (IsKnownEntry(entryId)) return false;
        var match = ScoringMatch(matchId, now);
        var team = Team(teamId);
        var rule = ActiveRule(match, ruleId);
        if (!rule.IsCounted) throw new DomainException("score.objective", "Objectives are reported, not counted.");
        if (rule.Type == RuleType.Streak) throw new DomainException("score.streak", "Streaks are counted automatically.");
        if (rule.Limit is { } limit && match.ReportedCount(teamId, ruleId) >= limit)
            throw new DomainException("score.limitReached", "The limit of this rule is reached.");

        match.State.Log.Add(new ScoreEntry
        {
            Id = entryId, Time = now, MatchTime = match.Elapsed(now), TeamId = teamId, RuleId = ruleId,
            MemberId = Attribute(match, team, rule, memberId)
        });
        return true;
    }

    /// <summary>
    /// The minus button: removes the team's last live instance of the rule. It cancels the latest one, so streaks
    /// are worked out as if it had never been there.
    /// </summary>
    public void RemoveScore(Guid matchId, Guid teamId, Guid ruleId, DateTimeOffset now)
    {
        var match = ScoringMatch(matchId, now);
        Team(teamId);
        var rule = ActiveRule(match, ruleId);
        if (!rule.IsCounted) throw new DomainException("score.objective", "Cancel the report instead.");
        if (rule.Type == RuleType.Streak) throw new DomainException("score.streak", "Streaks are counted automatically.");
        var last = match.Entries(teamId, ruleId).LastOrDefault() ?? throw new DomainException("score.nothingToRemove", "Nothing to remove.");
        last.RemovedAt = now;
    }

    /// <summary>Reports an objective for the referee to decide. Returns false if this report was already received.</summary>
    public bool ReportObjective(Guid matchId, Guid entryId, Guid teamId, Guid ruleId, DateTimeOffset now)
    {
        if (IsKnownEntry(entryId)) return false;
        var match = ScoringMatch(matchId, now);
        var team = Team(teamId);
        var rule = ActiveRule(match, ruleId);
        if (!rule.IsClaimed) throw new DomainException("claim.notObjective", "Only objectives are reported.");
        if (match.CurrentClaim(teamId, ruleId) is { Claim: ClaimStatus.Pending or ClaimStatus.Approved })
            throw new DomainException("claim.exists", "This objective is already reported.");

        match.State.Log.Add(new ScoreEntry
        {
            Id = entryId, Time = now, MatchTime = match.Elapsed(now), TeamId = teamId, RuleId = ruleId,
            MemberId = Attribute(match, team, rule, null), Claim = ClaimStatus.Pending
        });
        return true;
    }

    public void CancelReport(Guid matchId, Guid teamId, Guid ruleId, DateTimeOffset now)
    {
        var match = PhoneMatch(matchId) ?? throw new DomainException("match.notRunning", "No match is running.");
        if (match.CurrentClaim(teamId, ruleId) is not { Claim: ClaimStatus.Pending } claim)
            throw new DomainException("claim.notPending", "Only a report waiting for the referee can be cancelled.");
        claim.RemovedAt = now;
    }

    public void DecideClaim(Guid entryId, bool approve, DateTimeOffset now)
    {
        var entry = Claim(entryId);
        if (entry.Claim != ClaimStatus.Pending) throw new DomainException("claim.decided", "This report is already decided.");
        entry.Claim = approve ? ClaimStatus.Approved : ClaimStatus.Rejected;
        entry.DecidedAt = now;
        CurrentMatch!.State.FinishPromptDismissed = false;
    }

    public void UndoDecision(Guid entryId)
    {
        var entry = Claim(entryId);
        if (entry.Claim == ClaimStatus.Pending) throw new DomainException("claim.notDecided", "This report is not decided yet.");
        entry.Claim = ClaimStatus.Pending;
        entry.DecidedAt = null;
    }

    /// <summary>
    /// Phones resend entries they are not sure about (after a reconnect); those are ignored, also once the match they
    /// were counted in is over.
    /// </summary>
    private bool IsKnownEntry(Guid entryId) => Matches.Any(m => m.State.Log.Any(e => e.Id == entryId));

    private ScoreEntry Claim(Guid entryId)
    {
        var match = CurrentMatch ?? throw new DomainException("match.notRunning", "No match in progress.");
        return match.State.Log.FirstOrDefault(e => e.Id == entryId && e.IsLive && e.Claim is not null)
            ?? throw new DomainException("claim.notFound", "No such report.");
    }

    private static ScoringRule ActiveRule(MatchItem match, Guid ruleId)
    {
        var rule = match.Game.Rule(ruleId);
        if (!rule.IsActive) throw new DomainException("rule.notFound", "No such scoring rule.");
        return rule;
    }

    /// <summary>Per member points go to the current player in hot seat games, otherwise to the chosen member (or the team only).</summary>
    private static Guid? Attribute(MatchItem match, Team team, ScoringRule rule, Guid? memberId)
    {
        if (!rule.IsPerMember) return null;
        if (match.Game.IsHotSeat) return match.State.Roles[team.Id].PlayerId;
        if (memberId is null) return null;
        var member = team.Member(memberId.Value);
        if (!member.IsActive) throw new DomainException("member.inactive", "This member is switched off.");
        return member.Id;
    }

    // ----- Agenda -----

    /// <summary>Items which have not started yet can be moved, removed or changed.</summary>
    public int FirstUpcomingIndex
    {
        get
        {
            var last = Agenda.FindLastIndex(i => i.IsStarted);
            return last + 1;
        }
    }

    public void MoveItem(Guid itemId, int newIndex)
    {
        var item = UpcomingItem(itemId);
        if (newIndex < FirstUpcomingIndex || newIndex >= Agenda.Count) throw new DomainException("agenda.moveInvalid", "Only upcoming items can be reordered.");
        Agenda.Remove(item);
        Agenda.Insert(newIndex, item);
    }

    public void RemoveItem(Guid itemId) => Agenda.Remove(UpcomingItem(itemId));

    public void SetBreakDuration(Guid itemId, TimeSpan duration)
    {
        if (UpcomingItem(itemId) is not BreakItem item) throw new DomainException("agenda.notBreak", "Only breaks have a duration.");
        Guard.BreakDuration(duration);
        item.Duration = duration;
    }

    /// <param name="id">The id the agenda draft gave the new item (later changes of the draft refer to it), or a new one.</param>
    public MatchItem AddMatch(Game game, Guid? id = null)
    {
        EnsureNotFinished();
        game.Validate();
        var item = new MatchItem { Id = NewItemId(id), Game = game.Clone() };
        Agenda.Add(item);
        return item;
    }

    /// <param name="id">See <see cref="AddMatch"/>.</param>
    public BreakItem AddBreak(TimeSpan duration, Guid? id = null)
    {
        EnsureNotFinished();
        Guard.BreakDuration(duration);
        var item = new BreakItem { Id = NewItemId(id), Duration = duration };
        Agenda.Add(item);
        return item;
    }

    /// <summary>Upcoming matches' rules can still be tuned.</summary>
    public void UpdateMatchGame(Guid itemId, Game game)
    {
        if (UpcomingItem(itemId) is not MatchItem item) throw new DomainException("agenda.notMatch", "Only matches have a game.");
        game.Validate();
        game.CheckReplaces(item.Game);
        item.Game = game.Clone();
    }

    /// <summary>Excludes a played match from the results, or restores it.</summary>
    public void SetMatchIncluded(Guid itemId, bool included)
    {
        EnsureNotFinished();
        if (Item(itemId) is not MatchItem { IsComplete: true } match) throw new DomainException("agenda.notPlayed", "Only played matches can be excluded.");
        match.IsActive = included;
    }

    /// <summary>Plays a match again: a copy goes after the current item, the original is excluded.</summary>
    /// <param name="replayId">See <see cref="AddMatch"/>.</param>
    public MatchItem ReplayMatch(Guid itemId, Guid? replayId = null)
    {
        EnsureNotFinished();
        if (Item(itemId) is not MatchItem { IsComplete: true } original) throw new DomainException("agenda.notPlayed", "Only played matches can be replayed.");
        var replay = new MatchItem { Id = NewItemId(replayId), Game = original.Game.Clone(), ReplayOfId = original.Id };
        original.IsActive = false;
        Agenda.Insert(FirstUpcomingIndex, replay);
        return replay;
    }

    private Guid NewItemId(Guid? id)
    {
        if (id is { } taken && Agenda.Any(i => i.Id == taken)) throw new DomainException("agenda.idTaken", "Another agenda item has this id.");
        return id ?? Guid.NewGuid();
    }

    private AgendaItem UpcomingItem(Guid itemId)
    {
        EnsureNotFinished();
        var item = Item(itemId);
        if (item.IsStarted) throw new DomainException("agenda.started", "Started items cannot be changed.");
        return item;
    }

    // ----- Organizer -----

    /// <summary>The organizer changes the event's name, description, or (before the first match) its planned start.</summary>
    public void UpdateDetails(string name, string description, DateTimeOffset plannedStart)
    {
        EnsureNotFinished();
        name = Guard.Name(name, "event.nameRequired", "The event needs a name.");
        if (plannedStart != PlannedStart && AnyMatchStarted)
            throw new DomainException("event.started", "The planned start cannot change once a match started.");
        Name = name;
        Description = description.Trim();
        PlannedStart = plannedStart;
    }

    /// <summary>Hides the event (restorable). A running event has to be finished first.</summary>
    public void Remove()
    {
        if (IsRunning) throw new DomainException("event.running", "Finish the event first.");
        IsActive = false;
    }

    public void Restore() => IsActive = true;

    // ----- Finish -----

    public void Finish(DateTimeOffset now)
    {
        EnsureNotFinished();
        if (Matches.Any(m => !m.IsComplete))
            throw new DomainException("event.matchesLeft", "Every match must be played (or removed) first.");
        foreach (var item in Agenda.OfType<BreakItem>().Where(b => b.IsStarted && !b.IsComplete)) item.EndedAt = now;
        FinishedAt = now;
    }

    public void RevealWinner(DateTimeOffset now)
    {
        if (FinishedAt is null) throw new DomainException("event.notFinished", "Finish the event first.");
        if (ArchivedAt is not null) throw new DomainException("event.archived", "The event is archived.");
        if (WinnerRevealedAt is not null) throw new DomainException("event.revealed", "The winner is already revealed.");
        WinnerRevealedAt = now;
    }

    /// <summary>
    /// Archives an event which is not running: the member photos are deleted (the store removes the files),
    /// everything else is kept and no command changes the event any more. It cannot be undone.
    /// </summary>
    public void Archive(DateTimeOffset now)
    {
        if (IsRunning) throw new DomainException("event.running", "Finish the event first.");
        if (ArchivedAt is not null) throw new DomainException("event.archived", "The event is already archived.");
        ArchivedAt = now;
        foreach (var member in Teams.SelectMany(t => t.Members)) member.Picture = null;
    }

    // ----- Time -----

    /// <summary>
    /// Applies everything due by <paramref name="now"/>: hot seat rounds and spy swaps, the end of the time,
    /// breaks starting after certification, breaks ending, scheduled match starts. Returns true if anything changed.
    /// </summary>
    public bool Advance(DateTimeOffset now)
    {
        // Every step records a new fact (a rotation, an end, a start), so the loop settles
        var changed = false;
        while (Step(now)) changed = true;
        return changed;
    }

    private bool Step(DateTimeOffset now)
    {
        if (FinishedAt is not null || ArchivedAt is not null) return false;
        switch (CurrentItem)
        {
            case MatchItem { IsStarted: true } match when match.State.EndedAt is null:
                return AdvanceMatch(match, now);
            case MatchItem { IsStarted: false } match when match.StartAtSchedule && TeamsBlockingStart() is null && ScheduledStart(match) is { } due && due <= now:
                StartAt(match, due);
                return true;
            case BreakItem { IsStarted: false } item:
                {
                    var start = BreakStart(item);
                    if (start > now) return false;
                    item.StartedAt = start;
                    return true;
                }
            case BreakItem { EndsAt: { } end } item when end <= now:
                item.EndedAt = end;
                return true;
            default:
                return false;
        }
    }

    /// <summary>
    /// When the current break starts: when the item before it completed (it is complete, as the break is the current item),
    /// a leading break at the planned start.
    /// </summary>
    private DateTimeOffset BreakStart(BreakItem item) =>
        Previous(item) is { } previous ? previous.CompletedAt!.Value : PlannedStart;

    private bool AdvanceMatch(MatchItem match, DateTimeOffset now)
    {
        var state = match.State;
        var game = match.Game;
        var total = match.TotalLength();
        var elapsed = match.Elapsed(now);

        var interval = game.IsHotSeat ? game.HotSeatInterval : game.HasSpies ? game.SpySwapInterval : TimeSpan.Zero;
        if (interval > TimeSpan.Zero)
        {
            // Boundaries strictly before the end of the match time
            var reached = elapsed < total ? elapsed : total - TimeSpan.FromTicks(1);
            var due = reached < TimeSpan.Zero ? 0 : (int)(reached.Ticks / interval.Ticks);
            if (state.Rotations < due)
            {
                foreach (var team in ActiveTeams)
                {
                    var current = state.Roles[team.Id];
                    state.Roles[team.Id] = game.IsHotSeat
                        ? HotSeat.NextRound(team.Members, current, game.HasSpies)
                        : HotSeat.NextSpy(team.Members, current);
                }
                state.Rotations++;
                return true;
            }
        }

        if (elapsed >= total)
        {
            StopAt(match, match.WallTimeAt(total) ?? now, EndReason.TimeUp);
            return true;
        }
        return false;
    }

    private static void StopAt(MatchItem match, DateTimeOffset at, EndReason reason)
    {
        var state = match.State;
        state.Pauses.RemoveAll(p => p.StartAt >= at);
        foreach (var pause in state.Pauses.Where(p => p.EndAt > at)) pause.EndedAt = at;
        state.EndedAt = at;
        state.EndReason = reason;
    }

    private MatchItem RunningMatch(DateTimeOffset now)
    {
        var match = CurrentMatch;
        if (match is null || match.Status(now) is not (MatchStatus.Running or MatchStatus.Paused))
            throw new DomainException("match.notRunning", "No match is running.");
        return match;
    }

    /// <summary>Teams can score only while the match time runs (not during breaks, not after the end).</summary>
    private MatchItem ScoringMatch(Guid matchId, DateTimeOffset now)
    {
        if (PhoneMatch(matchId) is not { } match || match.Status(now) != MatchStatus.Running)
            throw new DomainException("score.locked", "Scoring is locked.");
        return match;
    }

    /// <summary>
    /// The current match if it is <paramref name="matchId"/>, null if that match is not the current one yet.
    /// </summary>
    /// <exception cref="DomainException">
    /// <c>score.matchOver</c>: that match is over (certified, abandoned or excluded). <c>agenda.notFound</c>: no such item.
    /// </exception>
    private MatchItem? PhoneMatch(Guid matchId)
    {
        if (CurrentMatch is { } match && match.Id == matchId) return match;
        if (Item(matchId).IsComplete) throw new DomainException("score.matchOver", "This match is over.");
        return null;
    }

    private void EnsureNotFinished()
    {
        if (FinishedAt is not null) throw new DomainException("event.finished", "The event is finished.");
        // An event archived before it started stays as it is: no new teams, members or photos
        if (ArchivedAt is not null) throw new DomainException("event.archived", "The event is archived.");
    }

    // ----- Copies -----

    public GameEvent DeepClone() =>
        JsonSerializer.Deserialize<GameEvent>(JsonSerializer.Serialize(this, DomainJson.Options), DomainJson.Options)!;
}
