import { GameView, MatchView, ScoreEventView } from '../../core/api/models';

/** How fast a team cools down: its scoring rate halves in this many seconds without points. */
export const halfLifeSeconds = 20;

/** The decay constant of the rate (per second). */
const decay = Math.LN2 / halfLifeSeconds;

/** The points of a game's typical score, when the game has no positive rule to tell. */
const fallbackPoints = 10;

/**
 * How many typical scores at once make a team hot at the start of a match: the smallest reference rate is the rate
 * right after that many, so the first few points of a match do not cause maximal heat.
 */
const warmUpScores = 4;

/** How many typical scores make a "large" one (a big objective), which sends flames onto the screen. */
export const largeScores = 3;

/**
 * The points of a typical score of the game: the median of its positive rules' points, the lower one of the middle
 * two (a game of coins and one big objective scores coins most of the time).
 */
export function typicalPoints(game: GameView): number {
  const points = game.rules
    .map((rule) => rule.points)
    .filter((points) => points > 0)
    .sort((a, b) => a - b);
  if (points.length === 0) return fallbackPoints;
  return points[(points.length - 1) >> 1];
}

/** The size of a score event in typical scores of its game: 1 for a typical one, more for a big objective. */
export function scoreSize(event: ScoreEventView, game: GameView): number {
  return event.points / typicalPoints(game);
}

/**
 * The heat of each team (0 to 1) at `now` (ms, server time), from the score log of the match:
 *
 * - The team's `rate` is the exponentially weighted moving average of the points it earns per second (half-life
 *   `halfLifeSeconds`): each score adds `points × ln 2 / half-life`, and the rate decays continuously, so it builds up
 *   during a streak and cools down within a minute without points. Penalties take their points off (not below 0).
 * - `heat = rate / reference`, where the reference is the highest rate any team reached in the match so far, at least
 *   the rate of `warmUpScores` typical scores at once, so heat works with any game's point scale.
 *
 * Score events after `now` (a view made a moment ahead of the device's clock) do not count yet.
 */
export function matchHeat(match: MatchView, teamIds: readonly string[], now: number): number[] {
  // A team without events yet has no rate: its time is long ago
  const rates = new Map(teamIds.map((id) => [id, { rate: 0, at: -Infinity }]));
  let reference = decay * warmUpScores * typicalPoints(match.game);
  for (const event of match.log ?? []) {
    const time = Date.parse(event.time);
    if (time > now) continue;
    // The log only has the match's teams
    const team = rates.get(event.teamId)!;
    // Each team's rate is only decayed at its own events: the time of its last one is kept with it
    const kept = team.rate * Math.exp((-decay * (time - team.at)) / 1000);
    team.rate = Math.max(0, kept + decay * event.points);
    team.at = time;
    reference = Math.max(reference, team.rate);
  }
  return teamIds.map((id) => {
    const { rate, at } = rates.get(id)!;
    const current = rate * Math.exp((-decay * (now - at)) / 1000);
    return Math.min(1, current / reference);
  });
}
