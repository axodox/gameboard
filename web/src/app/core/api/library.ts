import { RuleType } from './models';

/*
 * The game library as `GET /api/admin/games` and `/templates` send it: the domain's games and templates, with the
 * lengths as .NET TimeSpan text ("00:20:00", "1.02:00:00"), unlike the event views, which give seconds.
 */

/** A game of the library (only what the phones use of it; the admin pages use the whole `GameDocument`). */
export interface LibraryGame {
  id: string;
  isActive: boolean;
  name: string;
  description: string;
  icon: string;
  matchLength: string;
  hotSeatInterval: string;
  spySwapInterval: string;
}

/** A streak: `count` × the positive action `baseRuleId` within `windowSeconds`. */
export interface StreakDocument {
  baseRuleId: string;
  count: number;
  windowSeconds: number;
}

/** A scoring rule of a game (`ScoringRule`). Rules are switched off (`isActive`), never deleted once saved. */
export interface RuleDocument {
  id: string;
  isActive: boolean;
  name: string;
  description: string;
  icon: string;
  type: RuleType;
  /** Negative for negative actions. */
  points: number;
  isPerMember: boolean;
  /** Objectives only. */
  firstTeamBonus: number | null;
  /** Counted rules only. */
  limit: number | null;
  /** Streaks only. */
  streak: StreakDocument | null;
}

/** A game as the library stores it (`Game`); matches of templates and events keep their own copy. */
export interface GameDocument extends LibraryGame {
  rules: RuleDocument[];
}

/** An item of a template's agenda: a match with its own copy of a game, or a break. */
export interface TemplateItemDocument {
  id: string;
  game: GameDocument | null;
  /** A TimeSpan text for breaks, null for matches. */
  breakDuration: string | null;
}

/** An event template (`EventTemplate`). */
export interface TemplateDocument {
  id: string;
  isActive: boolean;
  name: string;
  description: string;
  /** The time of day the agenda starts at, "17:30:00". */
  plannedStartTime: string;
  maxTeams: number;
  agenda: TemplateItemDocument[];
}

/** A game picked from the library, with its lengths in seconds as in the event views. */
export interface GameSummary {
  readonly id: string;
  readonly name: string;
  readonly matchSeconds: number;
  readonly hotSeatSeconds: number;
  readonly spySwapSeconds: number;
}

const timeSpanText = /^(-)?(?:(\d+)\.)?(\d+):(\d+):(\d+(?:\.\d+)?)$/;

/** The seconds of a .NET TimeSpan text (`[-][d.]hh:mm:ss[.fffffff]`); NaN for anything else. */
export function parseTimeSpan(text: string): number {
  const parts = timeSpanText.exec(text);
  if (!parts) return NaN;
  const [, minus, days, hours, minutes, seconds] = parts;
  const total =
    Number(days ?? 0) * 86_400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return minus ? -total : total;
}

/** The .NET TimeSpan text of whole `seconds` (`[d.]hh:mm:ss`), as the server reads it. */
export function timeSpan(seconds: number): string {
  const total = Math.round(seconds);
  const days = Math.floor(total / 86_400);
  const pad = (value: number) => String(value).padStart(2, '0');
  const clock = `${pad(Math.floor(total / 3600) % 24)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
  return days > 0 ? `${days}.${clock}` : clock;
}

/** The summary of a library game. */
export function gameSummary(game: LibraryGame): GameSummary {
  return {
    id: game.id,
    name: game.name,
    matchSeconds: parseTimeSpan(game.matchLength),
    hotSeatSeconds: parseTimeSpan(game.hotSeatInterval),
    spySwapSeconds: parseTimeSpan(game.spySwapInterval),
  };
}
