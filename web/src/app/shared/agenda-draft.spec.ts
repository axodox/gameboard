import { GameSummary } from '../core/api/library';
import { gameDocument } from '../../testing/admin';
import { agendaBreak, agendaMatch, matchResult } from '../../testing/referee';
import { AgendaDraft, editAgenda, emptyAgendaDraft, isPlayed } from './agenda-draft';

describe('editAgenda', () => {
  const tower: GameSummary = {
    id: 'g2',
    name: 'Tower',
    matchSeconds: 900,
    hotSeatSeconds: 0,
    spySwapSeconds: 0,
  };
  /** Two matches played (one abandoned), one excluded, then a break, a match and a break to come. */
  const agenda = [
    agendaMatch('a1', 1, 'done', { result: matchResult(100, 50) }),
    agendaBreak('a2', 'done'),
    agendaMatch('a3', 2, 'abandoned', {
      result: matchResult(0, 0, { isAbandoned: true, winners: [] }),
    }),
    agendaMatch('a4', 3, 'excluded', { result: matchResult(10, 20) }),
    agendaBreak('b1', 'next'),
    agendaMatch('m5', 4, 'upcoming'),
    agendaBreak('b2', 'upcoming', { breakSeconds: 300 }),
  ];
  const draft = (overrides: Partial<AgendaDraft>): AgendaDraft => ({
    ...emptyAgendaDraft,
    ...overrides,
  });

  it('drops the new length of a break which started, and says so', () => {
    const started = agenda.map((item) =>
      item.id === 'b1' ? { ...item, status: 'running' as const } : item,
    );
    const { items, changes, lapsed } = editAgenda(
      started,
      draft({ durations: { b1: 900, b2: 600 }, removed: ['b1'] }),
    );
    expect(items.find((i) => i.id === 'b1')).toMatchObject({ fixed: true, seconds: 600 });
    expect(items.find((i) => i.id === 'b2')!.seconds).toBe(600);
    expect(changes).toEqual([{ op: 'breakDuration', itemId: 'b2', seconds: 600 }]);
    expect(lapsed).toEqual(['b1']);
  });

  it('knows the played matches', () => {
    expect(agenda.map(isPlayed)).toEqual([true, false, true, true, false, false, false]);
  });

  it('keeps the agenda as it is without changes', () => {
    const { items, changes, lapsed } = editAgenda(agenda, emptyAgendaDraft);
    expect(changes).toEqual([]);
    expect(lapsed).toEqual([]);
    expect(items.map((i) => [i.id, i.kind, i.fixed, i.number, i.seconds, i.included])).toEqual([
      ['a1', 'match', true, 1, 1200, true],
      ['a2', 'break', true, 0, 600, false],
      ['a3', 'match', true, 2, 1200, true],
      ['a4', 'match', true, 3, 1200, false],
      ['b1', 'break', false, 0, 600, false],
      ['m5', 'match', false, 4, 1200, false],
      ['b2', 'break', false, 0, 300, false],
    ]);
    expect(items[0].item).toBe(agenda[0]);
    expect(items[0].game!.name).toBe('Quick race');
    expect(items.every((i) => i.replayOf === null)).toBe(true);
  });

  it('works out the steps of every kind of change, in the order the server runs them', () => {
    const { items, changes } = editAgenda(
      agenda,
      draft({
        // Listed twice, and an item which is gone: both ignored
        order: ['n2', 'm5', 'n1', 'b1', 'n2', 'gone'],
        removed: ['b2', 'a2', 'gone'],
        durations: { b1: 900, n3: 1200 },
        added: [
          { kind: 'replay', id: 'n1', of: 'a3' },
          { kind: 'match', id: 'n2', game: tower },
          { kind: 'break', id: 'n3', seconds: 600 },
        ],
        included: { a1: false, a4: true },
      }),
    );
    expect(changes).toEqual([
      { op: 'remove', itemId: 'b2' },
      { op: 'replay', itemId: 'a3', newItemId: 'n1' },
      { op: 'addMatch', itemId: 'n2', gameId: 'g2' },
      { op: 'addBreak', itemId: 'n3', seconds: 1200 },
      { op: 'exclude', itemId: 'a1' },
      { op: 'include', itemId: 'a4' },
      { op: 'breakDuration', itemId: 'b1', seconds: 900 },
      { op: 'move', itemId: 'n2', index: 4 },
      { op: 'move', itemId: 'm5', index: 5 },
    ]);
    expect(
      items.map((i) => [i.id, i.kind, i.fixed, i.number, i.seconds, i.included, i.replayOf]),
    ).toEqual([
      ['a1', 'match', true, 1, 1200, false, null],
      ['a2', 'break', true, 0, 600, false, null],
      ['a3', 'match', true, 2, 1200, false, null],
      ['a4', 'match', true, 3, 1200, true, null],
      ['n2', 'match', false, 4, 900, false, null],
      ['m5', 'match', false, 5, 1200, false, null],
      ['n1', 'match', false, 6, 1200, false, 'a3'],
      ['b1', 'break', false, 0, 900, false, null],
      ['n3', 'break', false, 0, 1200, false, null],
    ]);
    expect(items[4].item).toBeNull();
    expect(items[4].game).toBe(tower);
  });

  it('puts the replays first and the added items last by default', () => {
    const { items, changes } = editAgenda(
      agenda,
      draft({
        added: [
          { kind: 'break', id: 'n3', seconds: 600 },
          { kind: 'replay', id: 'n1', of: 'a1' },
          { kind: 'replay', id: 'n4', of: 'a4' },
        ],
        // A replayed match can still count
        included: { a1: true },
      }),
    );
    expect(items.slice(4).map((i) => i.id)).toEqual(['n1', 'n4', 'b1', 'm5', 'b2', 'n3']);
    expect(changes).toEqual([
      { op: 'addBreak', itemId: 'n3', seconds: 600 },
      { op: 'replay', itemId: 'a1', newItemId: 'n1' },
      { op: 'replay', itemId: 'a4', newItemId: 'n4' },
      { op: 'include', itemId: 'a1' },
      // The server puts each replay first: the second one went before the first
      { op: 'move', itemId: 'n1', index: 4 },
    ]);
  });

  it('has nothing left to do for a draft which was saved already', () => {
    const saved = [...agenda, agendaMatch('n2', 5, 'upcoming')];
    const { items, changes } = editAgenda(
      saved,
      draft({
        added: [{ kind: 'match', id: 'n2', game: tower }],
        durations: { b1: 600 },
        included: { a1: true },
      }),
    );
    expect(changes).toEqual([]);
    expect(items.map((i) => i.id)).toEqual(saved.map((i) => i.id));
  });

  it('changes the games of upcoming matches, and drops those of matches which started', () => {
    const source = gameDocument({ id: 'g1', name: 'Quick race' });
    const longer = { ...source, matchLength: '00:30:00' };
    const withSource = agenda.map((item) => (item.kind === 'match' ? { ...item, source } : item));
    const tuned = gameDocument({ id: 'g2', name: 'Tower', matchLength: '00:10:00' });
    const { items, changes, lapsed } = editAgenda(
      withSource,
      draft({
        added: [{ kind: 'match', id: 'n2', game: tower }],
        games: { m5: longer, n2: tuned, a1: longer, gone: longer },
      }),
    );
    expect(changes).toEqual([
      { op: 'addMatch', itemId: 'n2', gameId: 'g2' },
      { op: 'game', itemId: 'm5', game: longer },
      { op: 'game', itemId: 'n2', game: tuned },
    ]);
    expect(items.map((i) => [i.id, i.game?.name, i.seconds])).toEqual([
      ['a1', 'Quick race', 1200],
      ['a2', undefined, 600],
      ['a3', 'Quick race', 1200],
      ['a4', 'Quick race', 1200],
      ['b1', undefined, 600],
      ['m5', 'Quick race', 1800],
      ['b2', undefined, 300],
      ['n2', 'Tower', 600],
    ]);
    expect(lapsed).toEqual(['a1']);

    // The same game as the match's copy changes nothing
    expect(editAgenda(withSource, draft({ games: { m5: source } })).changes).toEqual([]);
  });

  it('keeps everything when nothing started yet', () => {
    const fresh = [agendaMatch('m1', 1, 'next'), agendaBreak('b1', 'upcoming')];
    const { items, changes } = editAgenda(fresh, draft({ order: ['b1', 'm1'] }));
    expect(items.map((i) => [i.id, i.fixed])).toEqual([
      ['b1', false],
      ['m1', false],
    ]);
    expect(changes).toEqual([{ op: 'move', itemId: 'b1', index: 0 }]);
  });
});
