import { TestBed } from '@angular/core/testing';
import { agendaBreak, agendaMatch, matchResult } from '../../../testing/referee';
import { ScreenBed, screenTeams, screenView } from '../../../testing/screen';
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
    screenView({ phase: 'finished', agenda: agenda(), match: null, winners: null, ...overrides });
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
  });

  it('shows every match which counts, and the abandoned ones', async () => {
    await bed.open(results());
    expect(bed.get('.matches').style.gridTemplateColumns).toBe('repeat(3, minmax(0, 22rem))');
    expect(bed.texts('.card .label')).toEqual(['Match 1', 'Match 2', 'Match 4']);
    expect(bed.texts('.card .game')).toEqual(['Quick race', 'Quick race', 'Quick race']);
    expect(bed.rows('.card-scores')).toEqual(['120 : 80', '— : —', '30 : 40']);
    expect(bed.texts('.card .winner')).toEqual(['Team Orange by 40', 'Abandoned', 'Team Blue by 10']);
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
    // The losers' rings are pale
    const rings = [...bed.element.querySelectorAll<HTMLElement>('.roster .ring')].map(
      (ring) => ring.style.boxShadow,
    );
    expect(rings[0]).toContain('inset');
    expect(rings[2]).not.toContain('inset');
  });

  it('says when the winner won fewer matches', async () => {
    const teams = screenTeams(81, 80);
    teams[1].matchesWon = 2;
    await bed.open(results({ phase: 'revealed', teams, winners: [orangeId] }));
    expect(bed.text('.hero-text')).toBe('by 1 point · Team Blue won more matches (1 : 2)');
  });

  it('crowns the right team when it wins', async () => {
    await bed.open(results({ phase: 'revealed', teams: screenTeams(80, 120), winners: [blueId] }));
    expect(bed.text('h2')).toBe('Team Blue wins the event!');
  });

  it('calls a tie when both teams have the same total', async () => {
    await bed.open(
      results({ phase: 'revealed', teams: screenTeams(100, 100), winners: [orangeId, blueId] }),
    );
    expect(bed.text('h2')).toBe('It’s a tie! Both teams win');
    expect(bed.get('h2').style.color).toBe('var(--yellow)');
    expect(bed.text('.hero-text')).toBe('Equal event totals · matches won 1 : 0');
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

  it('puts the cards of many matches on two rows', async () => {
    const many = Array.from({ length: 7 }, (_, i) =>
      agendaMatch(`i${i}`, i + 1, 'done', { result: matchResult(10, 20) }),
    );
    await bed.open(results({ agenda: many }));
    expect(bed.get('.matches').style.gridTemplateColumns).toBe('repeat(4, minmax(0, 22rem))');
    expect(bed.text('header .label')).toBe('Final results · 7 matches');
  });

  it('thanks everyone, with the times and the size of the event', async () => {
    await bed.open(results());
    expect(bed.text('.thanks-title')).toBe('Thank you for playing!');
    expect(bed.text('.summary')).toBe(
      `${time('2026-12-06T17:30:00Z')} – ${time('2026-12-06T19:10:00Z')} · 3 matches · 4 players`,
    );
    expect(bed.texts('.roster .name')).toEqual(['Anna', 'Bence', 'Csaba', 'Dóra']);
  });

  it('shows the results in Hungarian', async () => {
    bed.language('hu');
    await bed.open(results());
    expect(bed.texts('.hero .score')).toEqual(['? ???', '? ???']);
  });
});
