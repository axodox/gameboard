import { EventView } from '../../core/api/models';
import { ScreenKind, leaders, sides } from '../screen-state';
import { matchHeat, scoreSize } from './heat';
import { lightRgb, rgb, Rgb } from './particles';

/** A team's side of the effects: its color, the color of its ash and how hot its stream burns (0 to 1). */
export interface SideFx {
  readonly color: Rgb;
  readonly ash: Rgb;
  readonly heat: number;
}

/** A score event of the match, as a burst of particles from its team's side. */
export interface ScoreFx {
  /** 0 for the left team, 1 for the right one. */
  readonly side: number;
  readonly memberId: string | null;
  /**
   * The score in typical scores of the game (`scoreSize`), below zero for a penalty: the burst grows with it, and a
   * large one (a big objective) sends flames onto the screen.
   */
  readonly size: number;
}

/** The color of a side without a team yet (before the event), and of ash. */
const noTeam = '#262D3B';
const grey: Rgb = rgb('#7D8594');

/** The heat of each side on a screen other than the scoreboard: calm, or the winner's side burning. */
function screenHeats(kind: ScreenKind, view: EventView): [number, number] {
  switch (kind) {
    case 'start':
      return [0.04, 0.04];
    case 'break':
      return [0.03, 0.03];
    case 'matchEnd': {
      const match = view.match!;
      if (match.status === 'abandoned') return [0.02, 0.02];
      if (match.status !== 'certified') return [0.3, 0.3];
      return burning(view, leaders(match), 0.2);
    }
    default:
      return view.winners ? burning(view, view.winners, 0.25) : [0.35, 0.35];
  }
}

/** The winners' sides burn at full heat (both on a draw, a bit less), the others at `cold`. */
function burning(view: EventView, winners: readonly string[], cold: number): [number, number] {
  const hot = winners.length > 1 ? 0.7 : 1;
  const [left, right] = sides(view);
  return [winners.includes(left.id) ? hot : cold, winners.includes(right.id) ? hot : cold];
}

/**
 * The sides of the effects for a screen of the event at `now` (ms, server time): the scoreboard follows the teams'
 * heat (`matchHeat`), the other screens burn calmly or for the winner. Before the event the ash takes the teams'
 * colors (the mockup's drifting motes), and a side without a team yet is grey.
 */
export function effectSides(kind: ScreenKind, view: EventView, now: number): SideFx[] {
  const teams = [view.teams[0], view.teams[1]];
  const heats =
    kind === 'scoreboard'
      ? matchHeat(
          view.match!,
          teams.map((team) => team.id),
          now,
        )
      : screenHeats(kind, view);
  return teams.map((team, index) => {
    const color = rgb(team?.color ?? noTeam);
    return { color, ash: kind === 'start' ? lightRgb(color, 0.5) : grey, heat: heats[index] };
  });
}

/** How old a score event may be (s) to still burst when it arrives: a screen catching up does not burst old ones. */
const freshSeconds = 10;

/**
 * The score events of the running match which arrived since the last frame, for the bursts of the scoreboard. The
 * events of the log when the screen opens (or a match starts) are already shown, and events older than
 * `freshSeconds` when they arrive (a screen reconnecting after a while) do not burst either.
 */
export class ScoreFeed {
  private match: string | null = null;
  private readonly seen = new Set<string>();

  /** The new score events on `kind` at `now` (ms, server time); nothing outside the scoreboard. */
  take(kind: ScreenKind | null, view: EventView | null, now: number): ScoreFx[] {
    const match = kind === 'scoreboard' ? view!.match! : null;
    if (!match) {
      this.match = null;
      return [];
    }
    const log = match.log ?? [];
    if (match.itemId !== this.match) {
      this.match = match.itemId;
      this.seen.clear();
      log.forEach((event) => this.seen.add(event.id));
      return [];
    }
    const [left] = sides(view!);
    const fresh: ScoreFx[] = [];
    for (const event of log) {
      if (this.seen.has(event.id)) continue;
      this.seen.add(event.id);
      if (now - Date.parse(event.time) > freshSeconds * 1000) continue;
      fresh.push({
        side: event.teamId === left.id ? 0 : 1,
        memberId: event.memberId,
        size: scoreSize(event, match.game),
      });
    }
    return fresh;
  }
}
