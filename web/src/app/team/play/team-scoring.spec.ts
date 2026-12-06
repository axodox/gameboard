import { TestBed } from '@angular/core/testing';
import {
  blueTeam,
  clickButton,
  matchView,
  role,
  rule,
  ruleScore,
  settle,
  TeamBed,
  teamEventView,
  textOf,
  textsOf,
} from '../../../testing/team';
import { team } from '../../../testing/views';
import { EventView, MatchView } from '../../core/api/models';
import { tickMs } from '../../core/live/server-clock';
import { TeamContext } from '../team-context';
import { ScoreQueue } from './score-queue';
import { doubleTapMs, TeamScoring } from './team-scoring';

const coins = rule({ id: 'r1', name: 'Coins', points: 10, isPerMember: true });
const fell = rule({ id: 'r2', name: 'Fell off', type: 'negative', points: -20, limit: 2 });
const streak = rule({
  id: 'r3',
  name: 'Streak',
  type: 'streak',
  points: 5,
  streak: { actionId: 'r1', action: 'Coins', count: 3, windowSeconds: 30 },
});
const castle = rule({ id: 'o1', name: 'Castle', type: 'objective', points: 200, firstTeamBonus: 100 });
const finish = rule({ id: 'o2', name: 'Finish', type: 'finish', points: 300 });
const flag = rule({ id: 'o3', name: 'Flag', type: 'objective', points: 50 });
const rules = [coins, fell, streak, castle, finish, flag];

const members = [
  ...team().members.map((m) => ({ ...m, isActive: true })),
  { id: 'm3', name: 'Cili', isActive: true, photo: null, photoConsent: false },
];

/** Team Orange's view of a running match (Anna plays, Cili is next, Bence spies). */
function scoringView(change: (match: MatchView) => void = () => undefined, overrides: Partial<EventView> = {}) {
  const match = matchView(rules);
  match.teams[0].total = 120;
  match.teams[1].total = 150;
  match.teams[0].members = [
    role('m1', { role: 'playing' }),
    role('m2', { role: 'spying' }),
    role('m3', { next: 'player' }),
  ];
  change(match);
  return teamEventView({
    phase: 'matchRunning',
    match,
    teams: [team({ isApproved: true, total: 500, members }), blueTeam({ total: 400 })],
    ...overrides,
  });
}

describe('TeamScoring', () => {
  let bed: TeamBed;
  let queue: ScoreQueue;
  let fixture: ReturnType<typeof TestBed.createComponent<TeamScoring>>;
  let element: HTMLElement;

  beforeEach(() => {
    bed = new TeamBed();
    bed.signIn();
    // The taps stay in the queue: the server does not answer
    vi.spyOn(TestBed.inject(TeamContext), 'command').mockReturnValue(new Promise(() => undefined));
    queue = TestBed.inject(ScoreQueue);
  });

  const create = async (view: EventView) => {
    await bed.open(view);
    fixture = TestBed.createComponent(TeamScoring);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const stable = () => settle(fixture);
  const rows = () => [...element.querySelectorAll<HTMLElement>('.rule:not(.objective)')];
  const row = (name: string) => rows().find((r) => r.querySelector('.rule-name')!.textContent === name)!;
  const objective = (name: string) =>
    [...element.querySelectorAll<HTMLElement>('.objective')].find(
      (r) => r.querySelector('.rule-name')!.textContent === name,
    )!;
  const plus = (name: string) => row(name).querySelector<HTMLButtonElement>('.plus')!;
  const minus = (name: string) => row(name).querySelector<HTMLButtonElement>('.minus')!;
  const count = (name: string) => row(name).querySelector('.count')!.textContent;
  const kinds = () => queue.commands().map((c) => `${c.kind} ${c.ruleId}${c.memberId ? ` ${c.memberId}` : ''}`);

  it('shows the time, the scores against the other team and the hot seat', async () => {
    const view = scoringView((match) => {
      match.round = { number: 2, seconds: 60, endsAt: '2026-12-06T17:00:30Z' };
    });
    await create(view);
    expect(textOf(element, 'h1')).toBe('Team Orange');
    expect(element.querySelector('a.team-button')!.getAttribute('href')).toBe('/edit');
    expect(textOf(element, '.clock-label')).toBe('Match 1 · time left');
    expect(textOf(element, '.clock-value')).toBe('10:00');
    expect(element.querySelector('.last-minute')).toBeNull();
    expect(textsOf(element, '.score .value')).toEqual(['120', '500']);
    expect(textsOf(element, '.delta.behind')).toEqual(['−30']);
    expect(textsOf(element, '.delta.ahead')).toEqual(['+100']);
    expect(element.style.getPropertyValue('--accent')).toBe('#FF8A3D');

    expect(textOf(element, '.who .name')).toBe('Anna');
    expect(textOf(element, '.round .label')).toBe('Round 2');
    expect(textOf(element, '.round-left')).toBe('0:30');
    expect(element.querySelector('.round-left.ending')).toBeNull();
    expect(element.querySelector<HTMLElement>('.bar div')!.style.width).toBe('50%');
    expect(textOf(element, '.seat-lines')).toContain('Next: Cili');
    expect(textOf(element, '.seat .spy')).toBe('Bence is spying on Team Blue');
    expect(textOf(element, '.seat .hint')).toBe('Player points go to Anna automatically.');
    expect(element.querySelector('.paused, .queued')).toBeNull();
    expect(textOf(element, '.provisional')).toContain('Scores are provisional');

    // The clocks count with the server's time
    bed.now += 25_000;
    await new Promise((resolve) => setTimeout(resolve, tickMs + 10));
    await stable();
    expect(textOf(element, '.clock-value')).toBe('9:35');
    expect(textOf(element, '.round-left')).toBe('0:05');
    expect(element.querySelector('.round-left.ending')).not.toBeNull();
  });

  it('shows overtime, the last minute and a draw', async () => {
    await create(
      scoringView((match) => {
        match.isOvertime = true;
        match.timeLeftSeconds = 42;
        match.teams[0].total = 150;
      }),
    );
    expect(textOf(element, '.clock-label')).toBe('Match 1 · overtime');
    expect(element.querySelector('.clock-value.last-minute')).not.toBeNull();
    expect(element.querySelectorAll('.delta.ahead, .delta.behind').length).toBe(1);
    // An equal score reads "±0", not a second score
    expect(textsOf(element, '.delta')).toEqual(['±0', '+100']);
  });

  it('shows a solo player, a player switched off during the round, and a round without its end', async () => {
    await create(
      scoringView((match) => {
        match.teams[0].members = [role('m1', { role: 'playerAndSpy' })];
        match.round = { number: 1, seconds: 60, endsAt: null };
      }),
    );
    expect(textOf(element, '.seat-lines')).toBe('Player / spy: the only player also watches the other team.');
    expect(element.querySelector('.round, .bar')).toBeNull();

    // The player was switched off: nobody has the player role until the next round
    await bed.push(scoringView((match) => (match.teams[0].members = [role('m1', { role: 'off' })])), fixture);
    expect(textOf(element, '.who .name')).toBe('Someone takes over');
    expect(textOf(element, '.seat .hint')).toBe(
      'The player was switched off: someone else finishes this round. Until the next one, player points go to the team.',
    );
    expect(element.querySelector('.seat app-avatar, .seat .spy')).toBeNull();
    expect(textOf(element, '.seat-lines')).toBe('');
    // Player points without a player go to the team
    plus('Coins').click();
    await stable();
    expect(textOf(element, '.last')).toBe('Last: Coins → team');
  });

  it('shows free play with the spy and the time to the swap', async () => {
    const free = (spySwapAt: string | null) =>
      scoringView((match) => {
        match.game = { ...match.game, hotSeatSeconds: 0 };
        match.teams[0].spySwapAt = spySwapAt;
      });
    await create(free('2026-12-06T17:00:45Z'));
    expect(element.querySelector('.seat')).toBeNull();
    expect(textOf(element, '.free .label')).toBe('Free play');
    expect(textOf(element, '.free .text')).toBe(
      'Everyone plays at once. After tapping + on a player action, pick who scored.',
    );
    expect(textOf(element, '.free .spy')).toBe('Bence is spying on Team Blue · swap in 0:45');

    // A break in the match holds the swap like the clock: the server pushes the swap back by the break
    const paused = free('2026-12-06T17:03:45Z');
    paused.phase = 'matchPaused';
    paused.match!.status = 'paused';
    paused.match!.pause = { startAt: '2026-12-06T17:00:00Z', endAt: '2026-12-06T17:03:00Z', seconds: 180 };
    await bed.push(paused, fixture);
    expect(textOf(element, '.free .spy')).toBe('Bence is spying on Team Blue · swap in 0:45');
    bed.now += 60_000;
    await new Promise((resolve) => setTimeout(resolve, tickMs + 10));
    await stable();
    expect(textOf(element, '.paused .big')).toBe('2:00');
    expect(textOf(element, '.free .spy')).toBe('Bence is spying on Team Blue · swap in 0:45');
    // A swap which is due (a late view) shows 0:00
    bed.now += 300_000;
    await new Promise((resolve) => setTimeout(resolve, tickMs + 10));
    await stable();
    expect(textOf(element, '.free .spy')).toBe('Bence is spying on Team Blue · swap in 0:00');
    bed.now -= 360_000;

    await bed.push(free(null), fixture);
    expect(textOf(element, '.free .spy')).toBe('Bence is spying on Team Blue');
    await bed.push(
      scoringView((match) => {
        match.game = { ...match.game, hotSeatSeconds: 0 };
        match.teams[0].members = [];
      }),
      fixture,
    );
    expect(element.querySelector('.free .spy')).toBeNull();
  });

  it('says the teams play together without spies, and asks who scored only for per member actions', async () => {
    await create(
      scoringView((match) => {
        // A streak is not tapped, even when it counts for a member
        const memberStreak = { ...streak, isPerMember: true };
        match.game = { ...match.game, hotSeatSeconds: 0, spySwapSeconds: 0, rules: [fell, memberStreak, castle] };
        match.teams[0].rules = [ruleScore(fell.id), ruleScore(streak.id), ruleScore(castle.id)];
        match.teams[0].members = [];
      }),
    );
    expect(textOf(element, '.free .label')).toBe('Teams play together');
    expect(textOf(element, '.free .text')).toBe('Everyone plays at once.');
  });

  it('counts the actions at once, with their limits', async () => {
    await create(scoringView());
    expect(textsOf(element, '.rule:not(.objective) .rule-name')).toEqual(['Coins', 'Fell off', 'Streak']);
    expect(textOf(row('Coins'), '.rule-points')).toBe('+10 each');
    expect(textOf(row('Fell off'), '.rule-points')).toBe('−20 each max 2');
    expect(textOf(row('Streak'), '.rule-points')).toBe('+5 each · 3 × Coins within 30 s');
    expect(row('Fell off').querySelector('.rule-points.negative')).not.toBeNull();
    expect(plus('Fell off').classList.contains('negative')).toBe(true);
    expect(minus('Coins').disabled).toBe(true);
    expect(plus('Coins').getAttribute('aria-label')).toBe('Add one Coins');

    // A streak is counted by the server: its count, without + and −
    expect(row('Streak').querySelectorAll('button')).toHaveLength(0);
    expect(count('Streak')).toBe('0');
    expect(textOf(row('Streak'), '.auto-tag')).toBe('Automatic');
    expect(row('Streak').querySelector('.auto-tag')!.getAttribute('title')).toBe(
      'Counted automatically from the actions logged',
    );

    plus('Coins').click();
    await stable();
    expect(count('Coins')).toBe('1');
    expect(textOf(element, '.last')).toBe('Last: Coins → Anna');

    // A double tap at the limit counts once
    plus('Fell off').click();
    await stable();
    plus('Fell off').click();
    plus('Fell off').click();
    await stable();
    expect(count('Fell off')).toBe('2');
    expect(textOf(row('Fell off'), '.limit.reached')).toBe('limit reached');
    expect(plus('Fell off').disabled).toBe(true);

    // The score line counts the taps the server has not shown yet, as the rows do: 120 + 10 − 40
    expect(textsOf(element, '.score .value')).toEqual(['90', '470']);
    expect(textsOf(element, '.delta')).toEqual(['−60', '+70']);

    minus('Coins').click();
    minus('Coins').click();
    await stable();
    expect(count('Coins')).toBe('0');
    expect(textOf(element, '.last')).toBe('Last: one Coins removed');
    expect(kinds()).toEqual(['score r1', 'score r2', 'score r2', 'remove r1']);
    expect(textsOf(element, '.score .value')).toEqual(['80', '460']);
  });

  it('counts what the view reports', async () => {
    await create(
      scoringView((match) => {
        match.teams[0].rules = rules.map((r) => ruleScore(r.id, { reported: r.id === 'o1' ? 0 : 2 }));
      }),
    );
    expect(count('Fell off')).toBe('2');
    expect(count('Streak')).toBe('2');
    expect(plus('Fell off').disabled).toBe(true);
    minus('Fell off').click();
    await stable();
    expect(count('Fell off')).toBe('1');
    expect(textOf(row('Fell off'), '.limit')).toBe('max 2');
  });

  it('asks who scored a player action in free play', async () => {
    await create(scoringView((match) => (match.game = { ...match.game, hotSeatSeconds: 0 })));
    plus('Coins').click();
    await stable();
    expect(textOf(element, 'app-who-scored h2')).toBe('Who scored?');
    expect(textsOf(element, 'app-who-scored .member > span')).toEqual(['Anna', 'Bence', 'Cili']);
    const member = element.querySelectorAll<HTMLButtonElement>('app-who-scored .member')[1];
    member.click();
    member.click();
    await stable();
    expect(element.querySelector('app-who-scored')).toBeNull();
    expect(textOf(element, '.last')).toBe('Last: Coins → Bence');

    plus('Coins').click();
    await stable();
    clickButton(element, 'Team only');
    await stable();
    expect(textOf(element, '.last')).toBe('Last: Coins → team');

    plus('Coins').click();
    await stable();
    clickButton(element, 'Cancel');
    await stable();
    expect(element.querySelector('app-who-scored')).toBeNull();
    expect(kinds()).toEqual(['score r1 m2', 'score r1']);
    expect(count('Coins')).toBe('2');
  });

  it('reports objectives and takes reports back, a double tap being one tap', async () => {
    await create(scoringView());
    expect(textsOf(element, '.objective .rule-points')).toEqual([
      '+200 · first team +100',
      '+300 · ends the game',
      '+50',
    ]);
    const button = () => objective('Castle').querySelector<HTMLButtonElement>('.report')!;
    button().click();
    button().click();
    await stable();
    expect(textOf(objective('Castle'), '.rule-points')).toBe('Reported · waiting for the referee');
    expect(textOf(objective('Castle'), '.report.cancel')).toBe('Cancel report');
    button().click();
    await stable();
    expect(kinds()).toEqual(['report o1']);

    bed.now += doubleTapMs;
    button().click();
    await stable();
    expect(textOf(objective('Castle'), '.report')).toBe('Report reached');
    expect(kinds()).toEqual(['report o1', 'cancel o1']);
  });

  it('shows the referee’s decisions', async () => {
    const claims = { o1: 'approved', o2: 'pending', o3: 'rejected' } as const;
    await create(
      scoringView((match) => {
        match.teams[0].rules = rules.map((r) =>
          ruleScore(r.id, { claim: claims[r.id as keyof typeof claims] ?? null, isFirst: r.id === 'o1' }),
        );
      }),
    );
    expect(textOf(objective('Castle'), '.approved')).toBe('Approved · first');
    expect(objective('Castle').querySelector('button')).toBeNull();
    expect(textOf(objective('Finish'), '.report.cancel')).toBe('Cancel report');
    expect(textOf(objective('Flag'), '.rule-points.rejected')).toContain('Rejected by the referee');
    expect(textOf(objective('Flag'), '.report')).toBe('Report reached');

    await bed.push(
      scoringView((match) => {
        match.teams[0].rules = rules.map((r) => ruleScore(r.id, { claim: r.id === 'o1' ? 'approved' : null }));
      }),
      fixture,
    );
    expect(textOf(objective('Castle'), '.approved')).toBe('Approved');
  });

  it('locks scoring during a break in the match', async () => {
    const paused = scoringView(
      (match) => {
        match.status = 'paused';
        match.pause = { startAt: '2026-12-06T16:59:00Z', endAt: '2026-12-06T17:02:00Z', seconds: 180 };
      },
      { phase: 'matchPaused' },
    );
    await create(scoringView((match) => (match.queuedPause = paused.match!.pause)));
    expect(textOf(element, '.queued')).toBe('A break starts at the end of this hot seat round.');
    plus('Coins').click();
    await stable();

    // Taps which come before the screen shows the break do not count
    bed.hubs.last.push('view', { ...paused, version: 500 });
    plus('Fell off').click();
    minus('Coins').click();
    objective('Castle').querySelector<HTMLButtonElement>('.report')!.click();
    await stable();
    expect(kinds()).toEqual(['score r1']);

    expect(textOf(element, '.paused .label')).toBe('Break in the match');
    expect(textOf(element, '.paused .big')).toBe('2:00');
    expect(element.querySelector('.queued')).toBeNull();
    expect(plus('Coins').disabled).toBe(true);
    expect(minus('Coins').disabled).toBe(true);
    expect(objective('Castle').querySelector<HTMLButtonElement>('.report')!.disabled).toBe(true);
    // The match clock stands still
    bed.now += 10_000;
    await bed.push(paused, fixture);
    expect(textOf(element, '.clock-value')).toBe('10:00');
  });

  it('hides empty sections', async () => {
    await create(scoringView((match) => (match.game = { ...match.game, rules: [] })));
    expect(element.querySelector('.rules')).toBeNull();
  });
});
