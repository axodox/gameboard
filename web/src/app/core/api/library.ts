/*
 * The game library as `GET /api/admin/games` sends it: the domain's games, with the lengths as .NET TimeSpan text
 * ("00:20:00", "1.02:00:00"), unlike the event views, which give seconds.
 */

/** A game of the library (only what the clients use of it). */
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

/** A game picked from the library, with its lengths in seconds as in the event views. */
export interface GameSummary {
  readonly id: string;
  readonly name: string;
  readonly matchSeconds: number;
  readonly hotSeatSeconds: number;
  readonly spySwapSeconds: number;
}

const timeSpan = /^(-)?(?:(\d+)\.)?(\d+):(\d+):(\d+(?:\.\d+)?)$/;

/** The seconds of a .NET TimeSpan text (`[-][d.]hh:mm:ss[.fffffff]`); NaN for anything else. */
export function parseTimeSpan(text: string): number {
  const parts = timeSpan.exec(text);
  if (!parts) return NaN;
  const [, minus, days, hours, minutes, seconds] = parts;
  const total =
    Number(days ?? 0) * 86_400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return minus ? -total : total;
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
