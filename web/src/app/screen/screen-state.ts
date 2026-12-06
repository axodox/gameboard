import { AgendaItemView, EventView, MatchView, TeamView } from '../core/api/models';
import { withAlpha } from '../core/color/color';

/** The screens the big screen switches between, following the event. */
export type ScreenKind = 'start' | 'scoreboard' | 'matchEnd' | 'break' | 'results';

/**
 * How long the result of a certified or abandoned match stays on the big screen, in seconds, before the break (or
 * "Starting soon") takes over: the break starts at once on certification, but everyone wants to see who won.
 */
export const matchEndSeconds = 60;

/** The screen for the phase of the event at `now` (ms, server time). */
export function screenOf(view: EventView, now: number): ScreenKind {
  switch (view.phase) {
    case 'beforeEvent':
      return 'start';
    case 'matchRunning':
      return 'scoreboard';
    case 'matchEnded':
      return 'matchEnd';
    case 'allPlayed':
      // A break after the last match ended: its result is old news, the final results come next
      return view.agenda.filter((item) => item.isActive).at(-1)!.kind === 'break'
        ? 'break'
        : 'matchEnd';
    case 'matchPaused':
      return 'break';
    case 'break':
    case 'waitingForMatch':
      return justCompleted(view.match, now) ? 'matchEnd' : 'break';
    default:
      return 'results';
  }
}

/** Whether the match was certified or abandoned less than `matchEndSeconds` ago. */
function justCompleted(match: MatchView | null, now: number): boolean {
  const completed = match?.completedAt;
  return !!completed && now - Date.parse(completed) < matchEndSeconds * 1000;
}

/** The agenda items still to come (or running), in order: what "Up next" and "Later" show. */
export function comingItems(view: EventView, except?: string): AgendaItemView[] {
  return view.agenda.filter(
    (item) =>
      item.isActive &&
      item.id !== except &&
      (item.status === 'running' || item.status === 'next' || item.status === 'upcoming'),
  );
}

/** The next match to play: the first match which has not started. */
export function nextMatch(view: EventView): AgendaItemView | null {
  return (
    view.agenda.find(
      (item) =>
        item.kind === 'match' &&
        item.isActive &&
        (item.status === 'next' || item.status === 'upcoming'),
    ) ?? null
  );
}

/** The number of matches on the agenda ("Match 2 of 5"); matches are numbered in agenda order. */
export function matchCount(view: EventView): number {
  return view.agenda.filter((item) => item.kind === 'match').length;
}

/** The color of a side without a team yet (before the event): its glow and its effects. */
export const noTeamColor = '#262D3B';

/**
 * The two teams of the scoreboard, left and right. The screens are laid out for two teams (the event's limit);
 * a match always has both, the event start shows any number.
 */
export function sides(view: EventView): [TeamView, TeamView] {
  return [view.teams[0], view.teams[1]];
}

/**
 * The background: each team's color painted from its side, fading out to a dark center (the effects renderer of M9
 * draws on it). `left` and `right` are the strengths of the glows (alpha at the edge).
 */
export function sideGlow(
  leftColor: string,
  rightColor: string,
  left: number,
  right: number,
): string {
  const inner = (strength: number) => Math.round(strength * 30) / 100;
  return (
    `linear-gradient(90deg, ${withAlpha(leftColor, left)} 0%, ${withAlpha(leftColor, inner(left))} 26%, ` +
    `rgba(11, 14, 20, 0) 46%, rgba(11, 14, 20, 0) 54%, ${withAlpha(rightColor, inner(right))} 74%, ` +
    `${withAlpha(rightColor, right)} 100%), var(--bg)`
  );
}

/** Which of two scores won: 0 for the first, 1 for the second, null for a draw. */
export function winnerOf(a: number, b: number): 0 | 1 | null {
  return a > b ? 0 : b > a ? 1 : null;
}

/**
 * The font size of a headline which stays on one line ("Team Orange wins the event!"): `largest` rem, smaller for
 * long team names (up to 40 characters), so the whole text fits the width of the screen.
 */
export function headlineSize(text: string, largest: number): string {
  return `${Math.min(largest, 200 / text.length)}rem`;
}

/** The teams with the highest score of the match (both on a draw). */
export function leaders(match: MatchView): string[] {
  const best = Math.max(...match.teams.map((team) => team.total));
  return match.teams.filter((team) => team.total === best).map((team) => team.teamId);
}

/**
 * Which sides won, left and right: on the match end of a certified match the leaders (both on a draw), on the
 * results the revealed winners; null on the other screens and before that.
 */
export function winningSides(kind: ScreenKind, view: EventView): [boolean, boolean] | null {
  let winners: readonly string[] | null = null;
  if (kind === 'matchEnd' && view.match!.status === 'certified') winners = leaders(view.match!);
  if (kind === 'results') winners = view.winners;
  if (!winners) return null;
  const [left, right] = sides(view);
  return [winners.includes(left.id), winners.includes(right.id)];
}

/** `hot` for the winning sides (`winningSides`), `cold` for the others. */
export function byWinner(
  [left, right]: [boolean, boolean],
  hot: number,
  cold: number,
): [number, number] {
  return [left ? hot : cold, right ? hot : cold];
}

/** The strengths of the side glows of a screen: the winner's side burns brighter on the match end and the results. */
export function glowStrengths(kind: ScreenKind, view: EventView): [number, number] {
  const won = winningSides(kind, view);
  switch (kind) {
    case 'start':
      return [0.26, 0.26];
    case 'scoreboard':
      return [0.34, 0.34];
    case 'break':
      return [0.18, 0.18];
    case 'matchEnd':
      if (view.match!.status === 'abandoned') return [0.14, 0.14];
      return won ? byWinner(won, 0.42, 0.22) : [0.26, 0.26];
    default:
      return won ? byWinner(won, 0.46, 0.14) : [0.22, 0.22];
  }
}
