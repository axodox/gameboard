import { TestBed } from '@angular/core/testing';
import { ClaimView, MatchView } from '../../core/api/models';
import {
  claim,
  RefereeBed,
  refereeMatch,
  refereePart,
  refereeView,
} from '../../../testing/referee';
import {
  blueId,
  clickButton,
  orangeId,
  rule,
  ruleScore,
  settle,
  textOf,
  textsOf,
} from '../../../testing/team';
import { Claims } from './claims';

describe('Claims', () => {
  let bed: RefereeBed;
  let fixture: ReturnType<typeof TestBed.createComponent<Claims>>;
  let element: HTMLElement;

  const objective = rule({ id: 'r2', name: 'Flag captured', type: 'objective', points: 50 });
  const bonus = rule({
    id: 'r3',
    name: 'Summit reached',
    type: 'objective',
    points: 30,
    firstTeamBonus: 20,
  });
  const finish = rule({ id: 'r4', name: 'Finish line', type: 'finish', points: 100 });
  const rules = [objective, bonus, finish];
  const live = (
    claims: ClaimView[],
    lastDecision: ClaimView | null = null,
    match: MatchView = refereeMatch(rules),
  ) =>
    refereeView({ phase: 'matchRunning', match, referee: refereePart({ claims, lastDecision }) });
  /** Team Orange got the first team bonus of "Summit reached". */
  const bonusTaken = refereeMatch(rules, {
    teams: refereeMatch(rules).teams.map((line) =>
      line.teamId === orangeId
        ? { ...line, rules: rules.map((r) => ruleScore(r.id, { isFirst: r.id === 'r3' })) }
        : line,
    ),
  });

  beforeEach(() => {
    bed = new RefereeBed();
    bed.signIn();
  });

  afterEach(() => bed.http.verify());

  const create = async (view = live([])) => {
    await bed.open(view);
    fixture = TestBed.createComponent(Claims);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const slider = (name: 'approve' | 'reject') =>
    element.querySelector<HTMLElement>(`.${name} [role=slider]`)!;
  const slide = async (name: 'approve' | 'reject') => {
    slider(name).dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
    await settle(fixture);
  };

  it('shows nothing without claims and decisions', async () => {
    await create();
    expect(element.querySelector('.claim, .last')).toBeNull();
  });

  it('shows the oldest claim with what it means, and the waiting ones', async () => {
    await create(
      live([
        claim('e1', orangeId, 'r2'),
        claim('e2', blueId, 'r3', { matchSeconds: 420 }),
        claim('e3', orangeId, 'r4'),
      ]),
    );
    expect(element.querySelectorAll('.claim').length).toBe(1);
    expect(textOf(element, '.claim .label')).toBe('Needs your decision · 1 of 3');
    expect(textOf(element, '.at')).toBe('at 5:00 match time');
    expect(textOf(element, '.title')).toBe('Team Orange reports: Flag captured');
    expect(textOf(element, '.detail')).toBe('+50 · Objective · once per match.');
    expect(textsOf(element, '.waiting-title')).toEqual([
      'Team Blue · Summit reached',
      'Team Orange · Finish line',
    ]);
    expect(textsOf(element, '.waiting-at')).toEqual(['7:00', '5:00']);

    await bed.push(live([claim('e2', blueId, 'r3'), claim('e3', orangeId, 'r4')]), fixture);
    expect(textOf(element, '.claim .label')).toBe('Needs your decision · 1 of 2');
    expect(textOf(element, '.detail')).toBe('+30 · The first team to reach it gets +20.');
    await bed.push(live([claim('e2', blueId, 'r3')], null, bonusTaken), fixture);
    expect(textOf(element, '.claim .label')).toBe('Needs your decision');
    expect(textOf(element, '.detail')).toBe('+30 · Team Orange already got the first team bonus.');
    expect(element.querySelector('.waiting')).toBeNull();
    await bed.push(live([claim('e3', orangeId, 'r4')]), fixture);
    expect(textOf(element, '.detail')).toBe('+100 · Ends the game for Team Orange.');
  });

  it('approves a claim with a slide, and undoes the decision', async () => {
    await create(live([claim('e1', orangeId, 'r2')]));
    await slide('approve');
    expect(slider('reject').getAttribute('aria-disabled')).toBe('true');
    const approved = claim('e1', orangeId, 'r2', {
      status: 'approved',
      decidedAt: '2026-12-06T17:00:00Z',
    });
    const request = await bed.run('PUT', '/claims/e1', live([], approved), fixture);
    expect(request.request.body).toEqual({ approve: true });
    const firstId = request.request.headers.get('X-Request-Id');
    expect(element.querySelector('.claim')).toBeNull();
    expect(element.querySelector('.last.approved')).not.toBeNull();
    expect(textOf(element, '.last-text')).toBe('Approved · Team Orange · Flag captured');

    clickButton(element, 'Undo');
    await settle(fixture);
    expect(element.querySelector<HTMLButtonElement>('.last button')!.disabled).toBe(true);
    await bed.run('DELETE', '/claims/e1', live([claim('e1', orangeId, 'r2')]), fixture);
    expect(element.querySelector('.last')).toBeNull();

    // Approved again: a new command (the server would answer the same id with the first approval, and do nothing)
    await slide('approve');
    const again = await bed.run('PUT', '/claims/e1', live([], approved), fixture);
    expect(again.request.headers.get('X-Request-Id')).not.toBe(firstId);
    expect(element.querySelector('.last.approved')).not.toBeNull();
  });

  it('says why a decision failed and brings the slider back', async () => {
    await create(live([claim('e2', blueId, 'r3')]));
    await slide('reject');
    expect(slider('approve').getAttribute('aria-disabled')).toBe('true');
    await bed.refuse('PUT', '/claims/e2', 'claim.decided', fixture);
    expect(textOf(element, '.claim .error')).toBe('This report was decided already.');
    expect(slider('reject').getAttribute('aria-disabled')).toBe('false');
    expect(slider('approve').getAttribute('aria-disabled')).toBe('false');

    await slide('reject');
    expect(element.querySelector('.claim .error')).toBeNull();
    const rejected = claim('e2', blueId, 'r3', {
      status: 'rejected',
      decidedAt: '2026-12-06T17:00:00Z',
    });
    const request = await bed.run('PUT', '/claims/e2', live([], rejected), fixture);
    expect(request.request.body).toEqual({ approve: false });
    expect(element.querySelector('.last.approved')).toBeNull();
    expect(textOf(element, '.last-text')).toBe('Rejected · Team Blue · Summit reached');
  });
});
