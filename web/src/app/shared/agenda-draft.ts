import { AgendaItemView, AgendaKind } from '../core/api/models';
import { GameDocument, GameSummary, gameSummary } from '../core/api/library';

/** The step of the − / + buttons of an upcoming break, in seconds (also its shortest length). */
export const breakStepSeconds = 300;
/** The longest break (`Guard.MaxBreak` on the server), in seconds. */
export const maxBreakSeconds = 4 * 3600;

/** An item the agenda editor adds: a match of a library game, a break, or a replay of a played match. */
export type AddedItem =
  | { readonly kind: 'match'; readonly id: string; readonly game: GameSummary }
  | { readonly kind: 'break'; readonly id: string; readonly seconds: number }
  | { readonly kind: 'replay'; readonly id: string; readonly of: string };

/**
 * Changes of an event's agenda, kept as a draft until they are saved: the referee's agenda editor (on the phone,
 * `gameboard.referee.agenda.{event}`) and the organizer's event editor.
 *
 * They are kept as wishes rather than as the steps to send: the steps are worked out against the agenda as it is
 * when they are saved (`editAgenda`). So the agenda may move on meanwhile (a match starts, the break ends, another
 * phone saved changes): what no longer applies drops out, and a draft which was saved already has nothing left.
 */
export interface AgendaDraft {
  /** The order of the upcoming items (added ones too), null while unchanged. */
  readonly order: readonly string[] | null;
  /** Upcoming items of the agenda to remove. */
  readonly removed: readonly string[];
  /** Item id → the new length of an upcoming break, in seconds. */
  readonly durations: Readonly<Record<string, number>>;
  readonly added: readonly AddedItem[];
  /** Played match id → whether it counts in the results (only where the referee changed it). */
  readonly included: Readonly<Record<string, boolean>>;
  /**
   * Item id → the new copy of the game of an upcoming match (its rules or length changed; the organizer's "Edit
   * rules"). Not used by the referee, whose phone keeps older drafts without it.
   */
  readonly games?: Readonly<Record<string, GameDocument>>;
}

export const emptyAgendaDraft: AgendaDraft = {
  order: null,
  removed: [],
  durations: {},
  added: [],
  included: {},
};

/** A step of `POST …/referee/agenda` (`AgendaChange` on the server). */
export type AgendaChange =
  | { readonly op: 'remove'; readonly itemId: string }
  | { readonly op: 'replay'; readonly itemId: string; readonly newItemId: string }
  | { readonly op: 'addMatch'; readonly itemId: string; readonly gameId: string }
  | { readonly op: 'addBreak'; readonly itemId: string; readonly seconds: number }
  | { readonly op: 'include' | 'exclude'; readonly itemId: string }
  | { readonly op: 'breakDuration'; readonly itemId: string; readonly seconds: number }
  | { readonly op: 'game'; readonly itemId: string; readonly game: GameDocument }
  | { readonly op: 'move'; readonly itemId: string; readonly index: number };

/** What the editor shows of a game. */
export type DraftGame = Omit<GameSummary, 'id'>;

/** An item of the agenda as the draft changes it. */
export interface DraftItem {
  readonly id: string;
  readonly kind: AgendaKind;
  /** The item of the agenda, null for one the draft adds. */
  readonly item: AgendaItemView | null;
  /** Started (played, running, or waiting for certification): it stays where it is. */
  readonly fixed: boolean;
  readonly game: DraftGame | null;
  /** The length: the game's match length, or the break's. */
  readonly seconds: number;
  /** Matches are numbered in agenda order (played and excluded ones too), breaks have 0. */
  readonly number: number;
  /** A played match counts in the results. */
  readonly included: boolean;
  /** The id of the played match this one replays. */
  readonly replayOf: string | null;
}

export interface EditedAgenda {
  /** The agenda with the changes: the fixed items, then the upcoming ones in their new order. */
  readonly items: readonly DraftItem[];
  /** The steps which make the agenda look like this; none when nothing would change. */
  readonly changes: readonly AgendaChange[];
  /**
   * Items which started meanwhile although the draft changed them: breaks of a new length (which changes on the
   * event control now) and matches with a changed game.
   */
  readonly lapsed: readonly string[];
}

const started: readonly string[] = ['done', 'abandoned', 'excluded', 'running', 'ended'];

/** A played match (certified or abandoned, maybe excluded): it can be replayed, excluded and restored. */
export function isPlayed(item: AgendaItemView): boolean {
  return item.result !== null;
}

/** Applies `draft` to `agenda`: the edited agenda and the steps to save it. */
export function editAgenda(agenda: readonly AgendaItemView[], draft: AgendaDraft): EditedAgenda {
  // Started items stay at the front (the server only reorders those after the last started one)
  const fixedCount = agenda.findLastIndex((item) => started.includes(item.status)) + 1;
  const fixed = agenda.slice(0, fixedCount);
  const byId = new Map(agenda.map((item) => [item.id, item]));
  const upcomingIds = new Set(agenda.slice(fixedCount).map((item) => item.id));
  const removed = new Set(draft.removed.filter((id) => upcomingIds.has(id)));
  const upcoming = agenda.slice(fixedCount).filter((item) => !removed.has(item.id));
  // An added item which is on the agenda was saved already (the phone did not hear the answer)
  const added = draft.added.filter((item) => !byId.has(item.id));
  const addedById = new Map(added.map((item) => [item.id, item]));
  const replays = added.filter((item) => item.kind === 'replay');
  const appended = added.filter((item) => item.kind !== 'replay');
  const replayed = new Set(replays.map((item) => item.of));

  const baseIncluded = (item: AgendaItemView) =>
    item.status !== 'excluded' && !replayed.has(item.id);
  const isIncluded = (item: AgendaItemView) => draft.included[item.id] ?? baseIncluded(item);
  const breakSeconds = (id: string, seconds: number) => draft.durations[id] ?? seconds;
  const games = draft.games ?? {};

  // ----- The edited agenda -----
  const defaultOrder = [...replays, ...upcoming, ...appended].map((item) => item.id);
  // The draft's order first (without items which are gone, or listed twice), then anything new
  const unordered = new Set(defaultOrder);
  const ordered = (draft.order ?? []).filter((id) => unordered.delete(id));
  const order = [...ordered, ...unordered];

  const sourceOf = (id: string) => {
    const item = byId.get(id);
    if (item)
      return { item, game: item.game, replayOf: item.replayOfId, seconds: item.breakSeconds ?? 0 };
    const extra = addedById.get(id)!;
    switch (extra.kind) {
      case 'match':
        return { item: null, game: extra.game, replayOf: null, seconds: 0 };
      case 'replay':
        return { item: null, game: byId.get(extra.of)!.game, replayOf: extra.of, seconds: 0 };
      case 'break':
        return { item: null, game: null, replayOf: null, seconds: extra.seconds };
    }
  };
  let number = 0;
  const describe = (id: string, isFixed: boolean): DraftItem => {
    const { item, replayOf, seconds, ...source } = sourceOf(id);
    // An upcoming match shows the game as the draft changed it
    const edited = isFixed ? undefined : games[id];
    const game = edited ? gameSummary(edited) : source.game;
    if (game) number++;
    return {
      id,
      kind: game ? 'match' : 'break',
      item,
      fixed: isFixed,
      game,
      // A break which started keeps its length here (a new one in the draft no longer applies)
      seconds: game ? game.matchSeconds : isFixed ? seconds : breakSeconds(id, seconds),
      number: game ? number : 0,
      included: !!item && isPlayed(item) && isIncluded(item),
      replayOf,
    };
  };
  const items = [
    ...fixed.map((item) => describe(item.id, true)),
    ...order.map((id) => describe(id, false)),
  ];

  // ----- The steps, in the order the server runs them -----
  const changes: AgendaChange[] = [...removed].map((itemId) => ({ op: 'remove', itemId }));
  for (const item of added) {
    if (item.kind === 'replay') changes.push({ op: 'replay', itemId: item.of, newItemId: item.id });
    else if (item.kind === 'match')
      changes.push({ op: 'addMatch', itemId: item.id, gameId: item.game.id });
    else
      changes.push({
        op: 'addBreak',
        itemId: item.id,
        seconds: breakSeconds(item.id, item.seconds),
      });
  }
  for (const item of fixed.filter((i) => isPlayed(i) && isIncluded(i) !== baseIncluded(i))) {
    changes.push({ op: isIncluded(item) ? 'include' : 'exclude', itemId: item.id });
  }
  for (const item of upcoming.filter((i) => i.kind === 'break')) {
    const seconds = breakSeconds(item.id, item.breakSeconds!);
    if (seconds !== item.breakSeconds)
      changes.push({ op: 'breakDuration', itemId: item.id, seconds });
  }
  // The rules of the upcoming matches: those of the agenda when they differ from the match's copy, added ones always
  for (const id of order) {
    const game = games[id];
    if (game && JSON.stringify(game) !== JSON.stringify(byId.get(id)?.source))
      changes.push({ op: 'game', itemId: id, game });
  }

  // The server puts a replay right after the started items and an added item at the end: then the moves follow
  const list = [...fixed, ...upcoming].map((item) => item.id);
  for (const item of replays) list.splice(fixedCount, 0, item.id);
  list.push(...appended.map((item) => item.id));
  const target = items.map((item) => item.id);
  for (let index = fixedCount; index < target.length; index++) {
    const id = target[index];
    if (list[index] === id) continue;
    changes.push({ op: 'move', itemId: id, index });
    list.splice(list.indexOf(id), 1);
    list.splice(index, 0, id);
  }
  const fixedIds = new Set(fixed.map((item) => item.id));
  const lapsed = [...Object.keys(draft.durations), ...Object.keys(games)].filter((id) =>
    fixedIds.has(id),
  );
  return { items, changes, lapsed };
}
