import type { GameDocument } from './library';

/*
 * The JSON the server sends (src/Gameboard.Server/Live/Views.cs): camelCase names, enums as camelCase strings,
 * times as ISO 8601 text, durations in seconds.
 */

/** Who a view is shaped for; also the roles of the live connection. */
export type ViewRole = 'screen' | 'team' | 'referee' | 'admin';

export type EventPhase =
  | 'beforeEvent'
  | 'matchRunning'
  | 'matchPaused'
  | 'matchEnded'
  | 'break'
  | 'waitingForMatch'
  | 'allPlayed'
  | 'finished'
  | 'revealed';

export type ItemStatus =
  'done' | 'abandoned' | 'excluded' | 'running' | 'ended' | 'next' | 'upcoming';
export type MatchStatus = 'notStarted' | 'running' | 'paused' | 'ended' | 'certified' | 'abandoned';
export type EndReason = 'timeUp' | 'referee' | 'allFinished';
export type RuleType = 'objective' | 'finish' | 'positive' | 'negative' | 'streak';
export type ClaimStatus = 'pending' | 'approved' | 'rejected';
export type CurrentRole = 'none' | 'playing' | 'spying' | 'playerAndSpy' | 'off';
export type NextRole = 'none' | 'player' | 'spy';
export type AgendaKind = 'match' | 'break';

/** Everything a client shows about an event, computed at `serverTime`. */
export interface EventView {
  /** The revision of the event: a client keeps the view with the highest one (see `LiveConnection`). */
  version: number;
  serverTime: string;
  role: ViewRole;
  teamId: string | null;
  id: string;
  name: string;
  description: string;
  plannedStart: string;
  phase: EventPhase;
  registrationOpen: boolean;
  maxTeams: number;
  isRefereePinSet: boolean;
  finishedAt: string | null;
  winnerRevealedAt: string | null;
  archivedAt: string | null;
  teams: TeamView[];
  /** The event winners (several on a shared win), once the winner is revealed. */
  winners: string[] | null;
  agenda: AgendaItemView[];
  estimatedEnd: string;
  /** The agenda break which is running. */
  break: BreakView | null;
  /** The current match, or after it the last one played. */
  match: MatchView | null;
  /** Referee and admin views only. */
  referee: RefereeView | null;
}

export interface TeamView {
  id: string;
  name: string;
  color: string;
  isApproved: boolean;
  isPinSet: boolean;
  members: MemberView[];
  /** Null on the final results until the winner is revealed (screen and team views). */
  total: number | null;
  matchesWon: number;
}

export interface MemberView {
  id: string;
  name: string;
  isActive: boolean;
  /** The address of the photo, null without one (the initials are shown). */
  photo: string | null;
  /** The member accepted the photo consent note. */
  photoConsent: boolean;
}

export interface AgendaItemView {
  id: string;
  kind: AgendaKind;
  /** Matches are numbered in agenda order, breaks have 0. */
  number: number;
  isActive: boolean;
  status: ItemStatus;
  start: string;
  end: string;
  game: GameView | null;
  breakSeconds: number | null;
  startAtSchedule: boolean;
  scheduledStart: string | null;
  replayOfId: string | null;
  result: MatchResultView | null;
  /** Admin views: the match's full copy of the game (switched off rules too), for "Edit rules". */
  source?: GameDocument | null;
}

export interface GameView {
  id: string;
  name: string;
  description: string;
  icon: string;
  matchSeconds: number;
  hotSeatSeconds: number;
  spySwapSeconds: number;
  rules: RuleView[];
}

export interface RuleView {
  id: string;
  name: string;
  description: string;
  icon: string;
  type: RuleType;
  points: number;
  isPerMember: boolean;
  limit: number | null;
  firstTeamBonus: number | null;
  /** Streak rules: when the team earns it. */
  streak: StreakView | null;
}

/** A streak: `count` × the positive action `action` within `windowSeconds`. */
export interface StreakView {
  /** The rule of the action, whose corrections the streak follows. */
  actionId: string;
  action: string;
  count: number;
  windowSeconds: number;
}

export interface MatchResultView {
  /** Team id → match score. */
  scores: Record<string, number>;
  winners: string[];
  isDraw: boolean;
  isAbandoned: boolean;
}

export interface BreakView {
  itemId: string;
  startedAt: string;
  endsAt: string;
  seconds: number;
}

export interface MatchView {
  itemId: string;
  number: number;
  game: GameView;
  status: MatchStatus;
  startedAt: string;
  endedAt: string | null;
  endReason: EndReason | null;
  completedAt: string | null;
  lengthSeconds: number;
  elapsedSeconds: number;
  timeLeftSeconds: number;
  endsAt: string | null;
  isOvertime: boolean;
  isTiePending: boolean;
  pause: PauseView | null;
  queuedPause: PauseView | null;
  round: RoundView | null;
  teams: TeamMatchView[];
  /** Screen and referee views: the score events, for the scoreboard effects. */
  log: ScoreEventView[] | null;
}

export interface PauseView {
  startAt: string;
  endAt: string;
  seconds: number;
}

export interface RoundView {
  number: number;
  seconds: number;
  endsAt: string | null;
}

export interface TeamMatchView {
  teamId: string;
  total: number;
  before: number;
  /** In a team view only for its own team. */
  rules: RuleScoreView[] | null;
  members: MemberMatchView[];
  spySwapAt: string | null;
}

export interface MemberMatchView {
  memberId: string;
  score: number;
  role: CurrentRole;
  next: NextRole;
}

export interface RuleScoreView {
  ruleId: string;
  reported: number;
  adjustment: number;
  counted: number;
  points: number;
  claim: ClaimStatus | null;
  /** Objectives: when the team reported it, in match time. */
  claimMatchSeconds: number | null;
  isFirst: boolean;
  bonus: number;
  /**
   * Streak rules in the referee view: the streaks the team keeps when the certification takes off the last 0, 1, 2,
   * … entries of its action (the index is the number taken off).
   */
  streakCounts?: number[] | null;
}

export interface ScoreEventView {
  id: string;
  time: string;
  teamId: string;
  memberId: string | null;
  points: number;
}

export interface RefereeView {
  claims: ClaimView[];
  lastDecision: ClaimView | null;
  isFinishPromptShown: boolean;
  startBlockedBy: string | null;
}

export interface ClaimView {
  entryId: string;
  teamId: string;
  ruleId: string;
  /** When the team reported it (wall clock). */
  time: string;
  /** When the team reported it, in match time. */
  matchSeconds: number;
  status: ClaimStatus;
  decidedAt: string | null;
}

/** An event on the games and events page. */
export interface EventSummary {
  id: string;
  templateId: string | null;
  name: string;
  description: string;
  isActive: boolean;
  createdAt: string;
  plannedStart: string;
  phase: EventPhase;
  finishedAt: string | null;
  winnerRevealedAt: string | null;
  archivedAt: string | null;
  teams: TeamSummary[];
  matchCount: number;
  matchesPlayed: number;
  /** When the first match started, null before. */
  startedAt: string | null;
  /** The agenda number of the match which runs, or once the event started, of the next one. */
  currentMatch: number | null;
  /** The matches on the agenda, excluded ones too. */
  agendaMatches: number;
  /** The member photos the event keeps (archiving deletes them). */
  photoCount: number;
}

export interface TeamSummary {
  id: string;
  name: string;
  color: string;
  total: number | null;
}

/** The answer to joining the live updates. */
export interface JoinResult {
  view: EventView | null;
  /** A session code (`session.revoked`, …), `event.notFound` or `request.invalid`. */
  error: string | null;
}

export interface ClientSettings {
  defaultLanguage: 'en' | 'hu';
}

export interface TokenResponse {
  token: string;
}

/** Whether a PIN is set, and the seconds left of a lockout of its sign in (after too many wrong PINs). */
export interface PinStatus {
  isSet: boolean;
  retryAfterSeconds: number | null;
}
