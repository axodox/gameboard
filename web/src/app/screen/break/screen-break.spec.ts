import { agendaBreak, agendaMatch, matchResult } from '../../../testing/referee';
import {
  at,
  sampleRules,
  ScreenBed,
  screenMatch,
  screenTeams,
  screenView,
} from '../../../testing/screen';
import { rule } from '../../../testing/team';
import { AgendaItemView, EventView } from '../../core/api/models';

describe('ScreenBreak', () => {
  let bed: ScreenBed;

  beforeEach(() => {
    bed = new ScreenBed();
  });

  const game = { ...screenMatch().game, description: 'Climb first.', rules: sampleRules };
  /** Match 1 played (Orange 120 : 80), the break running, Match 2 next with the sample rules, Match 3. */
  const agenda = (): AgendaItemView[] => [
    agendaMatch('i1', 1, 'done', { result: matchResult(120, 80) }),
    agendaBreak('b1', 'running'),
    agendaMatch('i2', 2, 'next', { game }),
    agendaMatch('i3', 3, 'upcoming'),
  ];
  const breakView = (overrides: Partial<EventView> = {}) =>
    screenView({
      phase: 'break',
      agenda: agenda(),
      match: null,
      break: { itemId: 'b1', startedAt: at(-300), endsAt: at(300), seconds: 600 },
      ...overrides,
    });
  const pills = () =>
    [...bed.element.querySelectorAll('footer .pill')].map((pill) => [
      pill.textContent!.trim(),
      pill.className.replace('pill', '').trim(),
    ]);

  it('counts down the break, with the next match and its scoring', async () => {
    await bed.open(breakView());
    expect(bed.text('header .label')).toBe('Friday team building · Break');
    expect(bed.text('.header-right')).toBe('Match 2 of 3 next');

    expect(bed.text('.center-label')).toBe('Break');
    expect(bed.text('.big')).toBe('5:00');
    expect(bed.get('.big').classList.contains('soon')).toBe(false);
    expect(bed.get('.fill').style.width).toBe('50%');
    expect(bed.text('.center-text')).toBe('The referee starts Match 2 after the break');

    expect(bed.text('.next > .label')).toBe('Up next');
    expect(bed.text('.next h2')).toBe('Match 2 · Quick race');
    expect(bed.text('.description')).toBe('Climb first.');
    expect(bed.texts('.game-chip')).toEqual(['20 min', 'Hot seat · 60 s rounds', 'Spies']);
    expect(bed.text('.scoring-label')).toBe('Scoring');
    expect(bed.rows('.scoring .rule')).toEqual([
      'Reach the summit +200',
      'Reach the summit · first team +100 bonus',
      'Coins collected +10 each',
      'Falls −20 each · max 8',
    ]);
    expect(bed.element.querySelectorAll('.scoring .rule.negative').length).toBe(1);
    expect(bed.text('.hint')).toContain('hot seat order');

    await bed.later(60_000);
    expect(bed.text('.big')).toBe('4:00');
  });

  it('says when the next match starts by itself', async () => {
    const view = breakView();
    view.agenda[2] = {
      ...view.agenda[2],
      startAtSchedule: true,
      scheduledStart: '2026-12-06T17:05:00Z',
    };
    await bed.open(view);
    expect(bed.text('.center-text')).toMatch(/^Match 2 starts automatically at \d\d:\d\d$/);
  });

  it('shows the event standings match by match', async () => {
    await bed.open(breakView());
    expect(bed.text('.standings > .label')).toBe('Event standings');
    expect(bed.rows('.team-total')).toEqual(['Team Orange 120', 'Team Blue 80']);
    const shares = [...bed.element.querySelectorAll<HTMLElement>('.share span')];
    expect(shares.map((share) => share.style.flex)).toEqual(['120 1 0%', '80 1 0%']);
    expect(bed.rows('.matches .match')).toEqual(['120 Match 1 80', '— Match 2 —', '— Match 3 —']);
    expect(bed.element.querySelectorAll('.match.played').length).toBe(1);
    const won = bed.get('.match .score.won');
    expect(won.textContent).toBe('120');
    expect(won.style.color).toBe('rgb(255, 138, 61)');
  });

  it('marks abandoned, excluded and drawn matches, and won by the right side', async () => {
    const view = breakView({
      teams: screenTeams(-10, 0),
      agenda: [
        agendaMatch('i1', 1, 'abandoned', { result: matchResult(0, 0, { isAbandoned: true }) }),
        agendaMatch('x', 2, 'excluded', { isActive: false }),
        agendaMatch('i3', 3, 'done', { result: matchResult(40, 40) }),
        agendaMatch('i4', 4, 'done', { result: matchResult(10, 50) }),
        agendaBreak('b1', 'running'),
        agendaMatch('i5', 5, 'next'),
      ],
    });
    await bed.open(view);
    expect(bed.rows('.matches .match')).toEqual([
      '— Match 1 · abandoned —',
      '— Match 2 · excluded —',
      '40 Match 3 40',
      '10 Match 4 50',
      '— Match 5 —',
    ]);
    expect(bed.texts('.match .score.won')).toEqual(['50']);
    // Nothing (or less) on both sides: equal shares
    const shares = [...bed.element.querySelectorAll<HTMLElement>('.share span')];
    expect(shares.map((share) => share.style.flex)).toEqual(['1 1 0%', '1 1 0%']);
    // The abandoned match is crossed out, not ticked like a played one
    expect(pills()).toEqual([
      ['Match 1 · abandoned', 'abandoned'],
      ['Match 3', 'done'],
      ['Match 4', 'done'],
      ['Break · now', 'now'],
      ['Match 5', 'coming'],
    ]);
    expect(bed.element.querySelectorAll('footer .pill.done svg').length).toBe(2);
    expect(bed.element.querySelectorAll('footer .pill.abandoned svg').length).toBe(1);
  });

  it('shows the agenda at the bottom', async () => {
    await bed.open(breakView());
    expect(pills()).toEqual([
      ['Match 1', 'done'],
      ['Break · now', 'now'],
      ['Match 2', 'coming'],
      ['Match 3', 'coming'],
    ]);
  });

  it('says the final results follow after the last break', async () => {
    await bed.open(
      breakView({
        agenda: [
          agendaMatch('i1', 1, 'done', { result: matchResult(1, 0) }),
          agendaBreak('b1', 'running'),
        ],
      }),
    );
    expect(bed.element.querySelector('.next')).toBeNull();
    expect(bed.text('header .label')).toBe('Friday team building · Break');
    expect(bed.text('.header-right')).toBe('');
    expect(bed.text('.center-text')).toBe('The final results follow after the break');

    // The break is over: the final results come next (not the result of the last match again)
    await bed.push(
      breakView({
        phase: 'allPlayed',
        break: null,
        match: screenMatch({ status: 'certified', completedAt: at(-900) }),
        agenda: [
          agendaMatch('i1', 1, 'done', { result: matchResult(1, 0) }),
          agendaBreak('b1', 'done'),
        ],
      }),
    );
    expect(bed.element.querySelector('app-match-end')).toBeNull();
    expect(bed.text('header .label')).toBe('Friday team building · Final results');
    expect(bed.text('.center-label')).toBe('Up next');
    expect(bed.text('.big')).toBe('Final results');
    expect(bed.get('.big').classList.contains('soon')).toBe(true);
    expect(bed.text('.center-text')).toBe('The referee announces the final results in a moment');
    expect(pills()).toEqual([
      ['Match 1', 'done'],
      ['Break', 'done'],
    ]);
  });

  it('shows "Starting soon" once the break is over', async () => {
    await bed.open(breakView({ phase: 'waitingForMatch', break: null }));
    expect(bed.text('.header-right')).toBe('Break time is up · Match 2 of 3 next');
    expect(bed.text('.center-label')).toBe('Get ready');
    expect(bed.text('.big')).toBe('Starting soon');
    expect(bed.get('.big').classList.contains('soon')).toBe(true);
    expect(bed.get('.fill').style.width).toBe('100%');
    expect(bed.text('.center-text')).toBe(
      'Teams, take your places: the referee starts Match 2 in a moment',
    );
    expect(pills()).toEqual([
      ['Match 1', 'done'],
      ['Break', 'coming'],
      ['Match 2 · next', 'now'],
      ['Match 3', 'coming'],
    ]);
  });

  it('waits for the next match without a break before it', async () => {
    const free = { ...game, hotSeatSeconds: 0, spySwapSeconds: 0, rules: [], description: '' };
    await bed.open(
      breakView({
        phase: 'waitingForMatch',
        break: null,
        agenda: [
          agendaMatch('i1', 1, 'done', { result: matchResult(1, 0) }),
          agendaMatch('i2', 2, 'next', { game: free }),
        ],
      }),
    );
    expect(bed.text('.header-right')).toBe('Match 2 of 2 next');
    expect(bed.texts('.game-chip')).toEqual(['20 min', 'Teams play together']);
    expect(bed.element.querySelector('.description')).toBeNull();
    expect(bed.element.querySelector('.scoring')).toBeNull();
    expect(bed.element.querySelector('.hint')).toBeNull();

    // The first match of the agenda (the one before was taken out), with an objective without a bonus
    const flag = rule({ id: 'flag', name: 'Capture the flag', type: 'objective', points: 50 });
    await bed.push(
      breakView({
        phase: 'waitingForMatch',
        break: null,
        agenda: [agendaMatch('i2', 1, 'next', { game: { ...free, rules: [flag] } })],
      }),
    );
    expect(bed.text('.header-right')).toBe('Match 1 of 1 next');
    expect(bed.rows('.scoring .rule')).toEqual(['Capture the flag +50']);
  });

  it('counts down a break in the match, with the time the match has left', async () => {
    const pause = { startAt: at(-180), endAt: at(120), seconds: 300 };
    await bed.open(
      screenView({
        phase: 'matchPaused',
        teams: screenTeams(500, 400),
        agenda: [
          agendaMatch('i1', 1, 'done', { result: matchResult(120, 80) }),
          agendaMatch('i2', 2, 'running', { game }),
        ],
        match: screenMatch({ status: 'paused', pause, timeLeftSeconds: 600, endsAt: null }),
      }),
    );
    expect(bed.text('header .label')).toBe('Friday team building · Match 2 paused');
    expect(bed.text('.header-right')).toBe('Match 2 of 2 · paused by the referee');
    expect(bed.text('.next > .label')).toBe('Resuming');
    expect(bed.texts('.game-chip')).toEqual(['10:00 left', 'Hot seat · 60 s rounds', 'Spies']);
    expect(bed.element.querySelector('.hint')).toBeNull();
    expect(bed.text('.center-label')).toBe('Short break');
    expect(bed.text('.big')).toBe('2:00');
    expect(bed.get('.fill').style.width).toBe('60%');
    expect(bed.text('.center-text')).toBe('Match 2 continues afterwards with 10:00 left');
    // The paused match counts with its score so far (30 : 20 on top of 120 : 80), without a winner yet
    expect(bed.rows('.team-total')).toEqual(['Team Orange 150', 'Team Blue 100']);
    expect(bed.rows('.matches .match')).toEqual(['120 Match 1 80', '30 Match 2 · so far 20']);
    expect(bed.texts('.match .score.won')).toEqual(['120']);
    expect(pills()).toEqual([
      ['Match 1', 'done'],
      ['Match 2 · paused', 'now'],
    ]);
  });
});
