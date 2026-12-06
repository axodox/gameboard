import { TestBed } from '@angular/core/testing';
import {
  blueId,
  blueTeam,
  matchView,
  orangeId,
  rule,
  ruleScore,
  settle,
  TeamBed,
  teamEventView,
  textOf,
  textsOf,
} from '../../../testing/team';
import { eventView, team } from '../../../testing/views';
import { AgendaItemView, EventView, MatchResultView, TeamView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TeamWaiting } from './team-waiting';

const [firstMatch, pause] = eventView().agenda;

/** A played match of the agenda. */
function played(id: string, number: number, result: Partial<MatchResultView>, overrides: Partial<AgendaItemView> = {}) {
  return {
    ...firstMatch,
    id,
    number,
    status: 'done',
    result: { scores: { [orangeId]: 755, [blueId]: 720 }, winners: [orangeId], isDraw: false, isAbandoned: false, ...result },
    ...overrides,
  } as AgendaItemView;
}

/** The next match of the agenda. */
function upcoming(number: number, overrides: Partial<AgendaItemView> = {}): AgendaItemView {
  return { ...firstMatch, id: `next${number}`, number, status: 'next', ...overrides };
}

const members = [
  { id: 'm1', name: 'Anna', isActive: true, photo: null, photoConsent: false },
  { id: 'm2', name: 'Bence', isActive: false, photo: null, photoConsent: false },
  { id: 'm3', name: 'Cili', isActive: true, photo: null, photoConsent: false },
];

function orange(overrides: Partial<TeamView> = {}): TeamView {
  return team({ isApproved: true, members, total: 1500, matchesWon: 1, ...overrides });
}

describe('TeamWaiting', () => {
  let bed: TeamBed;
  let fixture: ReturnType<typeof TestBed.createComponent<TeamWaiting>>;
  let element: HTMLElement;
  let i18n: I18n;

  beforeEach(() => {
    bed = new TeamBed();
    bed.signIn();
    i18n = TestBed.inject(I18n);
  });

  const create = async (view: EventView) => {
    await bed.open(view);
    fixture = TestBed.createComponent(TeamWaiting);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const show = (view: EventView) => bed.push(view, fixture);
  const hero = (selector: string) => textOf(element, `.hero ${selector}`);
  const time = (iso: string) => i18n.timeOfDay(iso);

  it('waits for the referee before the event, with the hot seat order of the first match', async () => {
    await create(eventView({ role: 'team', teamId: orangeId, teams: [orange({ isApproved: false })] }));
    expect(textOf(element, 'h1')).toBe('Team Orange');
    expect(element.querySelector('a.team-button')!.getAttribute('href')).toBe('/edit');
    expect(hero('.label')).toBe('Friday team building');
    expect(hero('.title')).toBe('Waiting for the referee');
    expect(hero('.text')).toContain('before Match 1 starts');
    expect(hero('.status')).toBe('Waiting for approval');
    expect(element.querySelector('.hero .status.ok')).toBeNull();
    expect(element.querySelector('.hero .big, .hero .result')).toBeNull();

    expect(textOf(element, '.next .label')).toBe(`Up next · ${time(firstMatch.start)}`);
    expect(textOf(element, '.next .small')).toBe('20 min');
    expect(textOf(element, '.next-title')).toBe('Match 1 · Quick race');
    expect(textOf(element, '.next-mode')).toBe('Hot seat · spies · 60 s rounds');
    expect(textOf(element, '.order .label')).toBe('Hot seat order');
    expect(element.querySelector('.order a.change')!.getAttribute('href')).toBe('/edit');
    expect(textsOf(element, '.member .position')).toEqual(['1', '–', '2']);
    expect(textsOf(element, '.member .small')).toEqual(['first player', 'switched off', 'first spy']);
    expect(element.querySelectorAll('.member.off').length).toBe(1);
    expect(element.querySelector('.report, .standing')).toBeNull();
    expect(textsOf(element, 'footer span')).toEqual(['Friday team building', 'This phone controls Team Orange']);

    await show(eventView({ role: 'team', teamId: orangeId, teams: [orange()] }));
    expect(hero('.status')).toBe('Approved by the referee');
    expect(element.querySelector('.hero .status.ok')).not.toBeNull();
  });

  it('shows the member order of a game without hot seat or spies', async () => {
    const solo = upcoming(1, {
      game: { ...firstMatch.game!, hotSeatSeconds: 0, spySwapSeconds: 0 },
      scheduledStart: '2026-12-06T17:40:00Z',
    });
    await create(teamEventView({ phase: 'beforeEvent', agenda: [solo], teams: [orange(), blueTeam()] }));
    expect(textOf(element, '.order .label')).toBe('Member order');
    expect(textOf(element, '.next .label')).toBe(`Up next · ${time('2026-12-06T17:40:00Z')}`);
    expect(textsOf(element, '.member .small')).toEqual(['', 'switched off', '']);

    // One active member does not spy
    const alone = [members[0], members[1]];
    await show(
      teamEventView({ agenda: [upcoming(1)], teams: [orange({ members: alone }), blueTeam()] }),
    );
    expect(textsOf(element, '.member .small')).toEqual(['first player', 'switched off']);
  });

  it('waits for the first match of an event without matches', async () => {
    await create(teamEventView({ agenda: [pause] }));
    expect(hero('.text')).toContain('before Match 1 starts');
    expect(element.querySelector('.next')).toBeNull();
  });

  it('counts down a break to the next match, with the event score', async () => {
    const agenda = [played('p1', 1, {}), { ...pause, status: 'running' } as AgendaItemView, upcoming(2)];
    const breakView = { itemId: 'i2', startedAt: '2026-12-06T16:55:00Z', endsAt: '2026-12-06T17:05:00Z', seconds: 600 };
    await create(teamEventView({ phase: 'break', break: breakView, agenda, teams: [orange(), blueTeam({ total: 1400 })] }));
    expect(hero('.label')).toBe('Break');
    expect(element.querySelector<HTMLElement>('.hero .label')!.style.color).toBe('var(--yellow)');
    // Not set to start at schedule: the match waits for the referee, so no start time
    expect(hero('.title')).toBe('Match 2 after the break');
    expect(hero('.big')).toBe('5:00');
    expect(hero('.text')).toContain('Stretch, grab a drink.');
    expect(element.querySelector('.next')).not.toBeNull();

    expect(textOf(element, '.standing .label')).toBe('Event score');
    expect(textsOf(element, '.standing .total')).toEqual(['1,500', '1,400']);
    expect(textsOf(element, '.standing .side')).toEqual(['Team Orange', 'Team Blue']);
    expect(textOf(element, '.played-title')).toBe('Match 1 · Quick race');
    expect(textOf(element, '.played .num')).toBe('755 : 720');
    expect(element.querySelector<HTMLElement>('.played .small-dot')!.style.background).toBe('rgb(255, 138, 61)');
    expect(textOf(element, '.standing .note')).toBe('Certified match results only.');

    // A break which ends the agenda; one which is over (the referee starts the next match)
    await show(teamEventView({ phase: 'break', break: { ...breakView, endsAt: '2026-12-06T16:59:00Z' }, agenda: [agenda[0]] }));
    expect(hero('.title')).toBe('Enjoy the break');
    expect(hero('.big')).toBe('0:00');
    // No match comes after it: the referee finishes the event
    expect(hero('.text')).toBe(
      'The referee finishes the event soon. Then the winner is revealed on the big screen.',
    );
    expect(element.querySelector('.next')).toBeNull();
    await show(
      teamEventView({ phase: 'break', break: breakView, agenda: [upcoming(2, { scheduledStart: '2026-12-06T17:20:00Z' })] }),
    );
    expect(hero('.title')).toBe(`Match 2 starts at ${time('2026-12-06T17:20:00Z')}`);
  });

  it('gets ready for the next match, at its scheduled time or soon', async () => {
    const scheduled = '2026-12-06T17:01:30Z';
    await create(teamEventView({ phase: 'waitingForMatch', agenda: [upcoming(2, { scheduledStart: scheduled })] }));
    expect(hero('.label')).toBe('Starting soon');
    expect(hero('.title')).toBe(`Match 2 starts at ${time(scheduled)}`);
    expect(hero('.big')).toBe('1:30');
    expect(hero('.text')).toContain('Get ready');
    await show(teamEventView({ phase: 'waitingForMatch', agenda: [upcoming(2)] }));
    expect(hero('.title')).toBe('Match 2 starts soon');
    expect(element.querySelector('.hero .big')).toBeNull();
    await show(
      teamEventView({ phase: 'waitingForMatch', agenda: [upcoming(2, { scheduledStart: '2026-12-06T16:00:00Z' })] }),
    );
    expect(hero('.big')).toBe('0:00');
  });

  it('shows the locked report until the referee certifies the match', async () => {
    const coins = rule({ id: 'r1', name: 'Coins' });
    const fell = rule({ id: 'r2', name: 'Fell off', type: 'negative', points: -20 });
    const castle = rule({ id: 'o1', name: 'Castle', type: 'objective', points: 200, firstTeamBonus: 100 });
    const flag = rule({ id: 'o2', name: 'Flag', type: 'objective', points: 50 });
    const finish = rule({ id: 'o3', name: 'Finish', type: 'finish', points: 300 });
    const match = matchView([coins, fell, castle, flag, finish], {
      status: 'ended',
      endedAt: '2026-12-06T16:58:00Z',
    });
    match.teams[0] = {
      ...match.teams[0],
      total: 410,
      before: 755,
      rules: [
        ruleScore('r1', { reported: 3, points: 30 }),
        ruleScore('r2', { reported: 1, points: -20 }),
        ruleScore('o1', { claim: 'approved', points: 300, bonus: 100, isFirst: true }),
        ruleScore('o2', { claim: 'pending', points: 0 }),
        ruleScore('o3'),
      ],
    };
    match.teams[1] = { ...match.teams[1], before: 720 };
    await create(teamEventView({ phase: 'matchEnded', match, agenda: [upcoming(1, { status: 'ended' })] }));
    expect(hero('.label')).toBe(`Match 1 ended at ${time('2026-12-06T16:58:00Z')}`);
    expect(hero('.title')).toBe('Waiting for the referee to certify');
    expect(hero('.status')).toBe('Not certified yet');
    expect(element.querySelector<HTMLElement>('.hero')!.style.borderColor).toBe('rgba(255, 210, 122, 0.4)');
    expect(element.querySelector('.next')).toBeNull();

    expect(textOf(element, '.report .label')).toBe('Your report · locked');
    expect(textsOf(element, '.report-row .report-label')).toEqual([
      'Coins',
      'Fell off',
      'Castle',
      'Castle · first team',
      'Flag',
      'Finish',
    ]);
    expect(textsOf(element, '.report-row .small')).toEqual(['×3', '×1', 'Approved', 'Bonus', 'Claimed', '–']);
    expect(textsOf(element, '.report-row .points')).toEqual(['+30', '−20', '+200', '+100', '0', '0']);
    expect(element.querySelectorAll('.report-row .points.negative').length).toBe(1);
    expect(textsOf(element, '.report-total span')).toEqual(['Reported total', '410']);

    expect(textOf(element, '.standing .label')).toBe('Event score · before Match 1');
    expect(textsOf(element, '.standing .total')).toEqual(['755', '720']);
    expect(textOf(element, '.standing .note')).toContain('Match 1 is added once the referee certifies it.');

    await show(teamEventView({ phase: 'matchEnded', match: { ...match, isTiePending: true } }));
    expect(hero('.status')).toBe('Time is up · it’s a tie');
    expect(hero('.text')).toContain('The referee adds overtime');
  });

  it('waits for the end of the event, then for the reveal', async () => {
    const agenda = [
      played('p1', 1, { winners: [orangeId] }),
      played('p2', 2, { winners: [blueId, orangeId], isDraw: true }),
      played('p3', 3, { isAbandoned: true, winners: [] }, { status: 'abandoned' }),
      played('p4', 4, { winners: [blueId] }, { isActive: false, status: 'excluded' }),
    ];
    const teams = [orange({ matchesWon: 1 }), blueTeam({ total: 1400, matchesWon: 2 })];
    await create(teamEventView({ phase: 'allPlayed', agenda, teams }));
    expect(hero('.label')).toBe('All matches played');
    expect(hero('.title')).toBe('Waiting for the referee');
    expect(textsOf(element, '.played .small')).toEqual(['abandoned', 'excluded']);
    // The abandoned match counts for nobody: no scores, as on the big screen
    expect(textsOf(element, '.played .num')).toEqual(['755 : 720', '755 : 720', '— : —', '755 : 720']);
    const dots = [...element.querySelectorAll<HTMLElement>('.played .small-dot')].map((d) => d.style.background);
    expect(dots).toEqual(['rgb(255, 138, 61)', 'var(--line)', 'var(--line)', 'rgb(61, 165, 255)']);
    expect(element.querySelector('a.team-button')).not.toBeNull();

    await show(teamEventView({ phase: 'finished', agenda, teams }));
    expect(hero('.title')).toBe('And the winner is…');
    expect(textOf(element, '.standing .label')).toBe('Matches won');
    expect(textsOf(element, '.standing .total')).toEqual(['1', '2']);
    expect(textOf(element, '.standing .note')).toContain('won by total points');
    expect(element.querySelector('a.team-button')).toBeNull();
  });

  it('shows the winner once revealed', async () => {
    const agenda = [played('p1', 1, {}), played('p2', 2, { winners: [blueId] })];
    const teams = [orange({ total: 3040, matchesWon: 1 }), blueTeam({ total: 3140, matchesWon: 1 })];
    await create(teamEventView({ phase: 'revealed', winners: [blueId], agenda, teams }));
    expect(hero('.label')).toBe('Event finished');
    expect(hero('.title')).toBe('Team Blue wins the event');
    expect(hero('.result')).toBe('3,040 : 3,140');
    expect(element.querySelector<HTMLElement>('.hero .result')!.style.color).toBe('rgb(61, 165, 255)');
    expect(hero('.text')).toBe('Team Orange won 1 of the 2 matches, and missed the title by 100 points. Great game!');
    expect(textOf(element, '.standing .label')).toBe('Final score');
    expect(textOf(element, '.standing .note')).toBe('Matches won: Team Orange 1, Team Blue 1.');
    const close = [orange({ total: 3040, matchesWon: 1 }), blueTeam({ total: 3041, matchesWon: 1 })];
    await show(teamEventView({ phase: 'revealed', winners: [blueId], agenda, teams: close }));
    expect(hero('.text')).toBe('Team Orange won 1 of the 2 matches, and missed the title by only 1 point. Great game!');
    const far = [orange({ total: 3040, matchesWon: 1 }), blueTeam({ total: 5140, matchesWon: 1 })];
    await show(teamEventView({ phase: 'revealed', winners: [blueId], agenda, teams: far }));
    expect(hero('.text')).toContain('missed the title by 2,100 points');

    await show(teamEventView({ phase: 'revealed', winners: [orangeId], agenda, teams }));
    expect(hero('.title')).toBe('Team Orange wins the event');
    expect(hero('.text')).toContain('Congratulations! Team Orange won 1 of the 2 matches');

    await show(teamEventView({ phase: 'revealed', winners: [orangeId, blueId], agenda, teams }));
    expect(hero('.title')).toBe('It’s a tie! Both teams win');
    expect(hero('.text')).toContain('Both teams finished with the same total.');

    await show(teamEventView({ phase: 'allPlayed', archivedAt: '2026-12-07T10:00:00Z', agenda, teams }));
    expect(element.querySelector('a.team-button')).toBeNull();
  });
});
