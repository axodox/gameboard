import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MockInstance } from 'vitest';
import { EventView, MatchView, RuleScoreView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import {
  agendaBreak,
  agendaMatch,
  claim,
  matchResult,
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
import { eventId, eventView } from '../../../testing/views';
import { RefereeCertify } from './referee-certify';

describe('RefereeCertify', () => {
  let bed: RefereeBed;
  let fixture: ReturnType<typeof TestBed.createComponent<RefereeCertify>>;
  let element: HTMLElement;
  let navigate: MockInstance;
  let i18n: I18n;
  const draftKey = `gameboard.referee.certify.${eventId}`;

  const coins = rule({ limit: 5 });
  // A streak of coins: counted by the server, it follows the corrections of the coins
  const laps = rule({
    id: 'r6',
    name: 'Laps',
    type: 'streak',
    points: 20,
    streak: { actionId: 'r1', action: 'Coins collected', count: 3, windowSeconds: 30 },
  });
  const flag = rule({ id: 'r2', name: 'Flag captured', type: 'objective', points: 50 });
  const summit = rule({
    id: 'r3',
    name: 'Summit reached',
    type: 'objective',
    points: 30,
    firstTeamBonus: 20,
  });
  const finish = rule({
    id: 'r4',
    name: 'Finish line',
    type: 'finish',
    points: 100,
    firstTeamBonus: 10,
  });
  const rules = [coins, laps, flag, summit, finish];

  const orangeLines: RuleScoreView[] = [
    ruleScore('r1', { reported: 3, points: 30 }),
    // The three coins make a lap; one coin less, and they make none
    ruleScore('r6', { reported: 1, points: 20, streakCounts: [1, 0, 0, 0] }),
    ruleScore('r2', { claim: 'approved', points: 50 }),
    ruleScore('r3', { claim: 'approved', points: 50, isFirst: true, bonus: 20 }),
    ruleScore('r4', { claim: 'pending' }),
  ];
  const blueLines: RuleScoreView[] = [
    ruleScore('r1'),
    ruleScore('r6', { streakCounts: [0] }),
    ruleScore('r2', { claim: 'rejected' }),
    ruleScore('r3'),
    ruleScore('r4'),
  ];
  const endedMatch = (
    lines = [orangeLines, blueLines],
    overrides: Partial<MatchView> = {},
  ): MatchView => {
    const match = refereeMatch(rules, {
      status: 'ended',
      endedAt: '2026-12-06T16:58:00Z',
      endReason: 'referee',
      timeLeftSeconds: 120,
      ...overrides,
    });
    return {
      ...match,
      teams: match.teams.map((line, index) => ({
        ...line,
        rules: lines[index],
        total: lines[index].reduce((sum, r) => sum + r.points, 0),
      })),
    };
  };
  const ended = (match: MatchView = endedMatch(), overrides: Partial<EventView> = {}) =>
    refereeView({
      phase: 'matchEnded',
      agenda: [
        agendaMatch('i1', 1, 'ended'),
        agendaBreak('i2', 'next'),
        agendaMatch('i3', 2, 'upcoming'),
      ],
      match,
      ...overrides,
    });
  /** The same coins for both teams (too slow for a lap): a draw. */
  const tiedLines = () =>
    rules.map((r) =>
      ruleScore(
        r.id,
        r.id === 'r1'
          ? { reported: 3, points: 30 }
          : r.id === 'r6'
            ? { streakCounts: [0, 0, 0, 0] }
            : {},
      ),
    );
  const tied = (overrides: Partial<MatchView> = {}) =>
    endedMatch([tiedLines(), tiedLines()], overrides);

  beforeEach(() => {
    bed = new RefereeBed();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    i18n = TestBed.inject(I18n);
  });

  afterEach(() => bed.http.verify());

  const create = async (view?: EventView) => {
    if (view) await bed.open(view);
    fixture = TestBed.createComponent(RefereeCertify);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const button = (label: string) =>
    element.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  const click = async (label: string) => {
    button(label).click();
    await settle(fixture);
  };
  const slider = () =>
    element.querySelector<HTMLElement>(
      'app-slide-to-confirm:not(.approve, .reject) [role=slider]',
    )!;
  const slide = async () => {
    slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
    await settle(fixture);
  };

  it('waits for the referee view', async () => {
    await create(eventView({ isRefereePinSet: true }));
    expect(textOf(element, '.loading')).toBe('Loading…');
    expect(element.querySelector('.sub, button.back-control, app-slide-to-confirm')).toBeNull();
  });

  it('says when no match waits for certification', async () => {
    bed.signIn();
    await create(refereeView({ phase: 'matchRunning', match: refereeMatch(rules) }));
    expect(textOf(element, '.hint')).toBe('No match is waiting for certification.');
    clickButton(element, 'Back to event control');
    expect(navigate).toHaveBeenCalledWith(['/referee', eventId]);
    await bed.push(refereeView(), fixture);
    expect(textOf(element, '.hint')).toBe('No match is waiting for certification.');
  });

  describe('the form', () => {
    beforeEach(() => bed.signIn());

    it('shows each team’s counts and objectives, with the totals and the result', async () => {
      await create(
        ended(endedMatch(), { referee: refereePart({ claims: [claim('e1', orangeId, 'r4')] }) }),
      );
      expect(textOf(element, '.sub')).toBe(
        `Referee · Match 1 ended at ${i18n.timeOfDay('2026-12-06T16:58:00Z')}`,
      );
      expect(textsOf(element, '[role=tab]')).toEqual(['Team Orange', 'Team Blue']);
      expect(element.querySelector('[role=tab]')!.getAttribute('aria-selected')).toBe('true');
      expect(textsOf(element, '.action-name')).toEqual(['Coins collected', 'Laps']);
      expect(textsOf(element, '.action-sub')).toEqual([
        'Reported ×3 · +10 each · max 5',
        'Formed ×1 · +20 each · 3 × Coins collected within 30 s',
      ]);
      expect(textsOf(element, '.final')).toEqual(['×3', '×1']);
      expect(button('One less Coins collected').disabled).toBe(false);
      // The streak is not corrected itself
      const lapsRow = element.querySelectorAll<HTMLElement>('.action')[1];
      expect(lapsRow.querySelectorAll('button')).toHaveLength(0);
      expect(textOf(lapsRow, '.auto-tag')).toBe('Automatic');
      expect(textsOf(element, '.objective-name')).toEqual([
        'Flag captured',
        'Summit reached',
        'Summit reached · first team',
        'Finish line',
      ]);
      expect(textsOf(element, '.objective-status')).toEqual([
        'Approved',
        'Approved',
        'Bonus · +20',
        'Waiting for you',
      ]);
      expect(element.querySelector<HTMLElement>('.objective-status.bonus')!.style.color).toBe(
        'rgb(255, 138, 61)',
      );
      expect(textOf(element, '.reported')).toBe('150');
      expect(textOf(element, '.certified')).toBe('150');
      expect(textOf(element, '.scores')).toBe('150 : 0');
      expect(textOf(element, '.result-text')).toBe('Team Orange wins');
      expect(element.querySelector('.draw-note')).toBeNull();
      expect(textOf(element, '.stopped')).toBe(
        'Match time is stopped and team scoring is locked. Certifying starts the break.',
      );
      // The reported objective is decided first
      expect(element.querySelector('app-claims .claim')).not.toBeNull();
      expect(textOf(element, '.decide')).toBe(
        'Decide the reported objectives above before certifying.',
      );
      expect(slider().getAttribute('aria-disabled')).toBe('true');
      expect(slider().getAttribute('aria-label')).toBe('Slide to certify both teams');

      element.querySelectorAll<HTMLButtonElement>('[role=tab]')[1].click();
      await settle(fixture);
      expect(element.querySelectorAll('[role=tab]')[1].getAttribute('aria-selected')).toBe('true');
      expect(textsOf(element, '.final')).toEqual(['×0', '×0']);
      expect(button('One less Coins collected').disabled).toBe(true);
      expect(textsOf(element, '.objective-status')).toEqual([
        'Rejected',
        'Not reported',
        'Team Orange was first',
        'Not reported',
      ]);
      expect(textOf(element, '.reported')).toBe('0');
    });

    it('corrects the counts, kept on the phone until certified', async () => {
      await create(ended());
      await click('One less Coins collected');
      // The latest coin goes: the lap goes with it
      expect(textsOf(element, '.final')).toEqual(['×2', '×0']);
      expect(textsOf(element, '.change')).toEqual(['−1', '−1']);
      expect(element.querySelector<HTMLElement>('.action')!.style.borderColor).toBe(
        'rgb(255, 138, 61)',
      );
      expect(textOf(element, '.certified')).toBe('120');
      expect(textOf(element, '.scores')).toBe('120 : 0');
      // Coins added by the referee have no time: they make no lap
      await click('One more Coins collected');
      await click('One more Coins collected');
      await click('One more Coins collected');
      expect(textsOf(element, '.final')).toEqual(['×5', '×1']);
      expect(button('One more Coins collected').disabled).toBe(true);
      expect(textOf(element, '.certified')).toBe('170');
      await click('One less Coins collected');

      // A reload keeps the corrections
      fixture.destroy();
      await create();
      expect(textsOf(element, '.final')).toEqual(['×4', '×1']);
      expect(textsOf(element, '.change')).toEqual(['+1']);
      expect(JSON.parse(localStorage.getItem(draftKey)!)).toEqual({
        itemId: 'i1',
        adjustments: { [orangeId]: { r1: 1 } },
      });
    });

    it('does not use the corrections of an earlier match', async () => {
      localStorage.setItem(
        draftKey,
        JSON.stringify({ itemId: 'i0', adjustments: { [orangeId]: { r1: 5 } } }),
      );
      await create(ended());
      expect(textsOf(element, '.final')).toEqual(['×3', '×1']);
    });

    it('certifies the corrections with the slide, and tries again after a failure', async () => {
      await create(ended());
      await click('One less Coins collected');
      element.querySelectorAll<HTMLButtonElement>('[role=tab]')[1].click();
      await settle(fixture);
      await click('One more Coins collected');
      await click('One less Coins collected');

      await slide();
      await bed.refuse('POST', '/match/certify', 'claims.pending', fixture);
      expect(textOf(element, '.error')).toBe('Decide the reported objectives first.');
      expect(slider().getAttribute('aria-disabled')).toBe('false');

      await slide();
      expect(element.querySelector('.error')).toBeNull();
      const certified = refereeView({
        phase: 'break',
        agenda: [
          agendaMatch('i1', 1, 'done', { result: matchResult(120, 0) }),
          agendaBreak('i2', 'running'),
          agendaMatch('i3', 2, 'next'),
        ],
        match: { ...endedMatch(), status: 'certified' },
      });
      const request = await bed.run('POST', '/match/certify', certified, fixture);
      expect(request.request.body).toEqual({ adjustments: { [orangeId]: { r1: -1 } } });
      expect(localStorage.getItem(draftKey)).toBeNull();
      expect(textOf(element, '.closed-title')).toBe('Certified · Team Orange wins');
      expect(textOf(element, '.closed-text')).toBe(
        'The big screen shows the certified result and the break has started.',
      );
      expect(element.querySelector('.closed.abandoned, .sub')).toBeNull();
      clickButton(element, 'Back to event control');
      expect(navigate).toHaveBeenCalledWith(['/referee', eventId]);
    });

    it('certifies a draw, or resumes for overtime', async () => {
      await create(
        ended(tied({ endReason: 'timeUp', timeLeftSeconds: 0, isTiePending: true }), {
          agenda: [agendaMatch('i1', 1, 'ended'), agendaMatch('i3', 2, 'next')],
        }),
      );
      expect(element.querySelector('.result.draw')).not.toBeNull();
      expect(textOf(element, '.result-text')).toBe('Draw');
      expect(element.querySelector('.draw-note')).not.toBeNull();
      // One note at a time in the footer
      expect(element.querySelector('.stopped')).toBeNull();
      expect(slider().getAttribute('aria-label')).toBe('Slide to certify as a draw');
      expect(element.querySelector('.list .label + .objectives')).not.toBeNull();

      const resume = element.querySelector<HTMLButtonElement>('.resume')!;
      expect(textOf(element, '.resume')).toBe('Resume for overtime');
      expect(resume.getAttribute('aria-expanded')).toBe('false');
      resume.click();
      await settle(fixture);
      expect(resume.getAttribute('aria-expanded')).toBe('true');
      expect(textsOf(element, '.time')).toEqual(['+2 min overtime', '+5 min overtime']);
      clickButton(element, '+5 min overtime');
      expect(bed.sheet.title).toBe('Add 5 min overtime?');
      bed.confirmation.cancel();
      await settle(fixture);
      expect(navigate).not.toHaveBeenCalled();
      clickButton(element, '+2 min overtime');
      void bed.confirmation.confirm();
      await bed.run(
        'POST',
        '/match/resume',
        refereeView({ phase: 'matchRunning', match: refereeMatch(rules) }),
        fixture,
      );
      expect(navigate).toHaveBeenCalledWith(['/referee', eventId]);
    });

    it('names the resume by what the server does, not by the corrected scores', async () => {
      // A tie at time up corrected to a win still resumes with overtime
      await create(
        ended(tied({ endReason: 'timeUp', timeLeftSeconds: 0, isTiePending: true }), {
          agenda: [agendaMatch('i1', 1, 'ended'), agendaMatch('i3', 2, 'next')],
        }),
      );
      await click('One more Coins collected');
      expect(element.querySelector('.result.draw')).toBeNull();
      expect(textOf(element, '.resume')).toBe('Resume for overtime');
      // No break follows
      expect(textOf(element, '.stopped')).toBe('Match time is stopped and team scoring is locked.');

      // A win at time up corrected to a draw resumes with plain time
      await bed.push(
        ended(tied({ endReason: 'timeUp', timeLeftSeconds: 0, isTiePending: false })),
        fixture,
      );
      await click('One less Coins collected');
      expect(element.querySelector('.result.draw')).not.toBeNull();
      expect(textOf(element, '.resume')).toBe('Resume match');
    });

    it('adds time to resume a match whose time ran out', async () => {
      await create(ended(endedMatch(undefined, { endReason: 'timeUp', timeLeftSeconds: 0 })));
      expect(textOf(element, '.resume')).toBe('Resume match');
      clickButton(element, 'Resume match');
      await settle(fixture);
      expect(textsOf(element, '.time')).toEqual(['+2 min', '+5 min', '+10 min']);
      clickButton(element, 'Resume match');
      await settle(fixture);
      expect(element.querySelector('.time')).toBeNull();
    });

    it('resumes a match ended by mistake at once', async () => {
      await create(ended());
      expect(element.querySelector('.resume')!.getAttribute('aria-expanded')).toBeNull();
      clickButton(element, 'Resume match');
      await settle(fixture);
      expect(element.querySelector<HTMLButtonElement>('.resume')!.disabled).toBe(true);
      await bed.refuse('POST', '/match/resume', 'match.notEnded', fixture);
      expect(navigate).not.toHaveBeenCalled();
      clickButton(element, 'Resume match');
      await bed.run(
        'POST',
        '/match/resume',
        refereeView({ phase: 'matchRunning', match: refereeMatch(rules) }),
        fixture,
      );
      expect(navigate).toHaveBeenCalledWith(['/referee', eventId]);
    });

    it('abandons the match', async () => {
      await create(ended());
      clickButton(element, 'Abandon match…');
      expect(bed.sheet.title).toBe('Abandon Match 1?');
      void bed.confirmation.confirm();
      await bed.run(
        'POST',
        '/match/abandon',
        refereeView({
          phase: 'waitingForMatch',
          agenda: [
            agendaMatch('i1', 1, 'abandoned', {
              result: matchResult(0, 0, { isAbandoned: true, winners: [] }),
            }),
            agendaMatch('i3', 2, 'next'),
          ],
          match: { ...endedMatch(), status: 'abandoned' },
        }),
        fixture,
      );
      expect(element.querySelector('.closed.abandoned')).not.toBeNull();
      expect(textOf(element, '.closed-title')).toBe('Match 1 abandoned');
      expect(textOf(element, '.closed-text')).toContain('Its scores count for neither team.');
    });
  });

  it('shows a certified draw', async () => {
    bed.signIn();
    await create(
      refereeView({
        phase: 'waitingForMatch',
        agenda: [
          agendaMatch('i1', 1, 'done', { result: matchResult(30, 30) }),
          agendaMatch('i3', 2, 'next'),
        ],
        match: { ...tied(), status: 'certified' },
      }),
    );
    expect(textOf(element, '.closed-title')).toBe('Certified · draw');
    expect(textOf(element, '.closed-text')).toBe('The big screen shows the certified result.');
  });

  it('has no lists for a game without counted rules or objectives', async () => {
    bed.signIn();
    const empty = refereeMatch([], {
      status: 'ended',
      endedAt: '2026-12-06T16:58:00Z',
      endReason: 'referee',
    });
    await create(ended(empty));
    expect(element.querySelector('.list')).toBeNull();
    expect(textOf(element, '.result-text')).toBe('Draw');
    expect(blueId).toBeDefined();
  });
});
