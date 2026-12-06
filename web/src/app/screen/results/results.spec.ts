import { TestBed } from '@angular/core/testing';
import { agendaBreak, agendaMatch, matchResult } from '../../../testing/referee';
import { members, ScreenBed, screenTeams, screenView } from '../../../testing/screen';
import { blueId, orangeId } from '../../../testing/team';
import { AgendaItemView, EventView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';

describe('Results', () => {
  let bed: ScreenBed;

  beforeEach(() => {
    bed = new ScreenBed();
  });

  /** Orange wins Match 1 by 40, Blue Match 4 by 10; Match 2 was abandoned, the excluded one is left out. */
  const agenda = (): AgendaItemView[] => [
    agendaMatch('i1', 1, 'done', { result: matchResult(120, 80) }),
    agendaBreak('b1', 'done', { end: '2026-12-06T17:55:00Z' }),
    agendaMatch('i2', 2, 'abandoned', { result: matchResult(0, 0, { isAbandoned: true }) }),
    agendaMatch('x', 3, 'excluded', { isActive: false }),
    agendaMatch('i3', 4, 'done', { result: matchResult(30, 40), end: '2026-12-06T19:10:00Z' }),
  ];
  const results = (overrides: Partial<EventView> = {}) =>
    screenView({
      phase: 'finished',
      agenda: agenda(),
      match: null,
      winners: null,
      finishedAt: '2026-12-06T19:12:00Z',
      ...overrides,
    });
  const time = (at: string) => TestBed.inject(I18n).timeOfDay(at);

  it('keeps the event totals secret until the referee reveals them', async () => {
    await bed.open(results());
    expect(bed.text('header .label')).toBe('Final results · 3 matches');
    expect(bed.text('h1')).toBe('Friday team building');
    expect(bed.text('.chip')).toBe('All results certified');
    expect(bed.text('h2')).toBe('And the winner is…');
    expect(bed.get('h2').classList.contains('suspense')).toBe(true);
    expect(bed.element.querySelector('.trophy')).toBeNull();
    expect(bed.texts('.hero .name')).toEqual(['Team Orange', 'Team Blue']);
    expect(bed.texts('.hero .score')).toEqual(['?,???', '?,???']);
    expect(bed.text('.hero-text')).toBe('Matches won 1 : 0 · the referee reveals the event totals');
    expect(bed.get('.hero-text').classList.contains('muted')).toBe(true);
    expect(bed.texts('.roster > .label')).toEqual(['Team Orange', 'Team Blue']);
    expect(bed.element.querySelector('.roster .tag')).toBeNull();
    expect(bed.get('.roster .members').style.zoom).toBe('1');
    // Nobody burns before the reveal
    expect(Object.values(bed.looks()).every((look) => look === null)).toBe(true);
  });

  /** Teams of 12 and 17 members. */
  const largeTeams = () => {
    const [orange, blue] = screenTeams();
    return [
      { ...orange, members: members(12, 'Orange') },
      { ...blue, members: members(17, 'Blue') },
    ];
  };
  const zooms = () =>
    [...bed.element.querySelectorAll<HTMLElement>('.roster .members')].map((m) => m.style.zoom);

  it('makes the members of large teams smaller, so the results fit the screen', async () => {
    bed.screen(1920, 1080);
    await bed.open(results({ teams: largeTeams() }));
    // Three rows of six at 80 %
    expect(zooms()).toEqual(['0.8', '0.8']);
  });

  it('gives the members less room once the winner and the trophy are revealed', async () => {
    bed.screen(1920, 1080);
    await bed.open(results({ teams: largeTeams(), phase: 'revealed', winners: [orangeId] }));
    // Three rows of eight at 65 %
    expect(zooms()).toEqual(['0.65', '0.65']);
  });

  it('keeps the members large on a taller screen', async () => {
    bed.screen(1600, 1200);
    await bed.open(results({ teams: largeTeams(), phase: 'revealed', winners: [orangeId] }));
    expect(zooms()).toEqual(['1', '1']);
  });

  it('makes the hero and the cards smaller when the rosters would not fit below them', async () => {
    const short = () => bed.get('.page').classList.contains('short');
    const compact = () => bed.get('.matches').classList.contains('compact');
    bed.screen(1920, 1080);
    await bed.open(results({ teams: largeTeams(), phase: 'revealed', winners: [orangeId] }));
    expect([short(), compact()]).toEqual([false, false]);

    // Zoomed in to 125 % (96 × 54 rem): not a row of members fits below the full hero and cards
    bed.screen(1920, 1080, 1.25);
    await bed.push(results({ phase: 'revealed', winners: [orangeId] }));
    expect([short(), compact()]).toEqual([true, true]);
    expect(zooms()).toEqual(['1', '1']);
    // Large teams: three rows of seven at half size, before and after the reveal
    await bed.push(results({ teams: largeTeams() }));
    expect([short(), compact()]).toEqual([true, true]);
    expect(zooms()).toEqual(['0.5', '0.5']);
    await bed.push(results({ teams: largeTeams(), phase: 'revealed', winners: [orangeId] }));
    expect(zooms()).toEqual(['0.5', '0.5']);
  });

  it('shows every match which counts, and the abandoned ones', async () => {
    await bed.open(results());
    expect(bed.get('.matches').style.gridTemplateColumns).toBe('repeat(3, minmax(0, 22rem))');
    expect(bed.texts('.card .label')).toEqual(['Match 1', 'Match 2', 'Match 4']);
    expect(bed.texts('.card .game')).toEqual(['Quick race', 'Quick race', 'Quick race']);
    expect(bed.rows('.card-scores')).toEqual(['120 : 80', '— : —', '30 : 40']);
    expect(bed.texts('.card .winner')).toEqual([
      'Team Orange by 40',
      'Abandoned',
      'Team Blue by 10',
    ]);
    const cards = [...bed.element.querySelectorAll<HTMLElement>('.card')];
    expect(cards.map((card) => card.style.borderTopColor)).toEqual([
      'rgb(255, 138, 61)',
      'var(--red)',
      'rgb(61, 165, 255)',
    ]);
  });

  it('crowns the winner of the event once revealed', async () => {
    await bed.open(results({ phase: 'revealed', winners: [orangeId] }));
    expect(bed.element.querySelector('.trophy')).not.toBeNull();
    expect(bed.text('h2')).toBe('Team Orange wins the event!');
    expect(bed.get('h2').style.color).toBe('rgb(255, 138, 61)');
    expect(bed.texts('.hero .score')).toEqual(['120', '80']);
    const scores = [...bed.element.querySelectorAll<HTMLElement>('.hero .score')];
    expect(scores.map((score) => score.style.opacity)).toEqual(['1', '0.75']);
    expect(bed.text('.hero-text')).toBe('by 40 points · matches won 1 : 0');
    expect(bed.get('.hero-text').classList.contains('muted')).toBe(false);
    expect(bed.texts('.roster > .label')).toEqual(['Team Orange · winners', 'Team Blue']);
    // The winners' label stands out from their fire
    expect(bed.texts('.roster.won > .label')).toEqual(['Team Orange · winners']);
    expect(bed.get('h2').style.fontSize).toBe('4.5rem');
    // The losers' rings are pale
    const rings = [...bed.element.querySelectorAll<HTMLElement>('.roster .ring')].map(
      (ring) => ring.style.boxShadow,
    );
    expect(rings[0]).toContain('inset');
    expect(rings[2]).not.toContain('inset');
    // The winners burn, but the one switched off
    expect(Object.values(bed.looks()).map((look) => look?.burning ?? false)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('says when the winner won fewer matches', async () => {
    const teams = screenTeams(81, 80);
    teams[1].matchesWon = 2;
    await bed.open(results({ phase: 'revealed', teams, winners: [orangeId] }));
    expect(bed.text('.hero-text')).toBe('by 1 point · Team Blue won more matches (1 : 2)');
  });

  it('writes a large margin the way it writes the totals', async () => {
    const teams = screenTeams(9040, 960);
    await bed.open(results({ phase: 'revealed', teams, winners: [orangeId] }));
    expect(bed.texts('.hero .score')).toEqual(['9,040', '960']);
    expect(bed.text('.hero-text')).toBe('by 8,080 points · matches won 1 : 0');
  });

  it('crowns the right team when it wins', async () => {
    await bed.open(results({ phase: 'revealed', teams: screenTeams(80, 120), winners: [blueId] }));
    expect(bed.text('h2')).toBe('Team Blue wins the event!');
  });

  it('keeps the winner on one line with a long team name', async () => {
    const [orange, blue] = screenTeams();
    const name = 'Wonderful Wizards of the Western Wing WW';
    const teams = [{ ...orange, name }, blue];
    await bed.open(results({ phase: 'revealed', teams, winners: [orangeId] }));
    const headline = `${name} wins the event!`;
    expect(bed.text('h2')).toBe(headline);
    expect(bed.get('h2').style.fontSize).toBe(`${200 / headline.length}rem`);
    // The name ends with "…" if it has to, "· winners" stays
    expect(bed.text('.roster .team-label .ellipsis')).toBe(name);
    expect(bed.text('.roster .team-label .tag')).toBe('· winners');
  });

  it('calls a tie when both teams have the same total', async () => {
    await bed.open(
      results({ phase: 'revealed', teams: screenTeams(100, 100), winners: [orangeId, blueId] }),
    );
    expect(bed.text('h2')).toBe('It’s a tie! Both teams win');
    expect(bed.get('h2').style.color).toBe('var(--yellow)');
    expect(bed.text('.hero-text')).toBe('Equal event totals · matches won 1 : 0');
    expect(bed.get('h2').style.fontSize).toBe('4.5rem');
    expect(bed.texts('.roster > .label')).toEqual(['Team Orange · winners', 'Team Blue · winners']);
  });

  it('marks a drawn match and the matches won by the left team', async () => {
    await bed.open(
      results({
        agenda: [
          agendaMatch('i1', 1, 'done', { result: matchResult(50, 50) }),
          agendaMatch('i2', 2, 'done', { result: matchResult(60, 10) }),
        ],
      }),
    );
    expect(bed.texts('.card .winner')).toEqual(['Draw', 'Team Orange by 50']);
    const cards = [...bed.element.querySelectorAll<HTMLElement>('.card')];
    expect(cards.map((card) => card.style.borderTopColor)).toEqual([
      'var(--yellow)',
      'rgb(255, 138, 61)',
    ]);
  });

  it('puts the cards of six matches on a row, smaller, and of more on two rows', async () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        agendaMatch(`i${i}`, i + 1, 'done', { result: matchResult(10, 20) }),
      );
    await bed.open(results({ agenda: many(5) }));
    expect(bed.get('.matches').classList.contains('compact')).toBe(false);
    await bed.push(results({ agenda: many(6) }));
    expect(bed.get('.matches').style.gridTemplateColumns).toBe('repeat(6, minmax(0, 22rem))');
    expect(bed.get('.matches').classList.contains('compact')).toBe(true);
    await bed.push(results({ agenda: many(7) }));
    expect(bed.get('.matches').style.gridTemplateColumns).toBe('repeat(4, minmax(0, 22rem))');
    expect(bed.text('header .label')).toBe('Final results · 7 matches');
  });

  it('keeps room for the members below two rows of cards', async () => {
    bed.screen(1920, 1080);
    const many = Array.from({ length: 8 }, (_, i) =>
      agendaMatch(`i${i}`, i + 1, 'done', { result: matchResult(10, 20) }),
    );
    await bed.open(results({ agenda: many, teams: largeTeams() }));
    // Two rows of ten at half size
    expect(zooms()).toEqual(['0.5', '0.5']);
  });

  it('thanks everyone, with the times and the size of the event', async () => {
    // From the start of the first match (a break before it does not count) to the finish, as on the event's card
    const opening = agendaBreak('b0', 'done', { start: '2026-12-06T17:20:00Z', end: '2026-12-06T17:30:00Z' });
    await bed.open(results({ agenda: [opening, ...agenda()] }));
    expect(bed.text('.thanks-title')).toBe('Thank you for playing!');
    expect(bed.text('.summary')).toBe(
      `${time('2026-12-06T17:30:00Z')} – ${time('2026-12-06T19:12:00Z')} · 3 matches · 4 players`,
    );
    expect(bed.texts('.roster .name')).toEqual(['Anna', 'Bence', 'Csaba', 'Dóra']);
  });

  it('shows the results in Hungarian', async () => {
    bed.language('hu');
    await bed.open(results());
    expect(bed.texts('.hero .score')).toEqual(['? ???', '? ???']);
    await bed.push(
      results({ phase: 'revealed', teams: screenTeams(9040, 960), winners: [orangeId] }),
    );
    // Hungarian groups the digits with a (narrow) space
    expect(bed.text('.hero-text')).toMatch(/^8\s080 ponttal · megnyert meccsek: 1 : 0$/);
  });
});
