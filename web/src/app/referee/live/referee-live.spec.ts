import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MockInstance } from 'vitest';
import { EventView, MatchView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import {
  agendaMatch,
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
import { eventId } from '../../../testing/views';
import { RefereeLive } from './referee-live';

describe('RefereeLive', () => {
  let bed: RefereeBed;
  let fixture: ReturnType<typeof TestBed.createComponent<RefereeLive>>;
  let element: HTMLElement;
  let navigate: MockInstance;
  let i18n: I18n;
  const time = (at: string | Date) => i18n.timeOfDay(at);

  const coins = rule();
  const falls = rule({ id: 'r5', name: 'Falls', type: 'negative', points: -5 });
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
  const rules = [coins, falls, flag, summit, finish];

  const live = (match: Partial<MatchView> = {}, overrides: Partial<EventView> = {}) =>
    refereeView({
      phase: match.status === 'paused' ? 'matchPaused' : 'matchRunning',
      agenda: [agendaMatch('i1', 1, 'running'), agendaMatch('i3', 2, 'upcoming')],
      match: refereeMatch(rules, match),
      ...overrides,
    });

  beforeEach(() => {
    bed = new RefereeBed();
    bed.signIn();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    i18n = TestBed.inject(I18n);
  });

  afterEach(() => bed.http.verify());

  const create = async (view = live()) => {
    await bed.open(view);
    fixture = TestBed.createComponent(RefereeLive);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const show = (view: EventView) => bed.push(view, fixture);

  it('counts the match time down, with its changes', async () => {
    await create();
    expect(textOf(element, '.sub')).toBe('Referee · Match 1 of 2');
    expect(textOf(element, 'h1')).toBe('Quick race');
    expect(textOf(element, '.pill')).toBe('Running');
    expect(textOf(element, '.timer .label')).toBe('Time remaining');
    expect(textOf(element, '.big')).toBe('10:00');
    expect(textOf(element, '.timer .small')).toBe('20:00 planned · no extension');
    expect(element.querySelector('.last-minute')).toBeNull();
    await bed.later(10_000, fixture);
    expect(textOf(element, '.big')).toBe('9:50');

    await show(live({ lengthSeconds: 1500, isOvertime: true, timeLeftSeconds: 45 }));
    expect(textOf(element, '.pill.yellow')).toBe('Overtime');
    expect(textOf(element, '.timer .label')).toBe('Overtime remaining');
    expect(textOf(element, '.timer .small')).toBe('20:00 planned · extended +5:00');
    expect(element.querySelector('.last-minute')).not.toBeNull();
    await show(live({ lengthSeconds: 900 }));
    expect(textOf(element, '.timer .small')).toBe('20:00 planned · shortened −5:00');
  });

  it('changes the match time after the slide', async () => {
    await create();
    clickButton(element, '+10 min');
    expect(bed.sheet).toMatchObject({ title: 'Add 10 min?', slideLabel: 'Slide to add 10 min' });
    expect(bed.sheet.detail).toBe(
      `Time left becomes 20:00, the match ends at ${time('2026-12-06T17:20:00Z')} instead of ${time('2026-12-06T17:10:00Z')}. The rest of the agenda moves too.`,
    );
    void bed.confirmation.confirm();
    const request = await bed.run('POST', '/match/time', live(), fixture);
    expect(request.request.body).toEqual({ seconds: 600 });

    // Taking off more than is left ends the match now
    await show(live({ timeLeftSeconds: 120, endsAt: '2026-12-06T17:02:00Z' }));
    clickButton(element, '−5 min');
    expect(bed.sheet.title).toBe('Take 5 min off?');
    expect(bed.sheet.slideLabel).toBe('Slide to remove 5 min');
    expect(bed.sheet.detail).toContain(
      `Time left becomes 0:00, the match ends at ${time('2026-12-06T17:00:00Z')}`,
    );
    bed.confirmation.cancel();
  });

  it('starts a break, at once or after the hot seat round, and cancels a queued one', async () => {
    await create();
    expect(textOf(element, '.break-note')).toBe(
      'A break pauses the match time and locks team scoring.',
    );
    clickButton(element, 'Start a break');
    expect(bed.sheet).toMatchObject({ title: 'Start a break?', color: 'var(--yellow)' });
    expect(bed.sheet.detail).toBe(
      'The match time pauses for 5 min and team scoring is locked. You can change its length.',
    );
    void bed.confirmation.confirm();
    const request = await bed.run('POST', '/match/break', live(), fixture);
    expect(request.request.body).toEqual({ seconds: 300 });

    const round = { number: 3, seconds: 60, endsAt: '2026-12-06T17:00:40Z' };
    await show(live({ round }));
    expect(textOf(element, '.break-note')).toBe(
      'Hot seat game: a break starts when the current round ends (0:40).',
    );
    clickButton(element, 'Start a break');
    expect(bed.sheet.detail).toContain('the 5 min break starts when the current round ends (0:40)');
    void bed.confirmation.confirm();
    const queuedPause = {
      startAt: '2026-12-06T17:00:40Z',
      endAt: '2026-12-06T17:05:40Z',
      seconds: 300,
    };
    await bed.run('POST', '/match/break', live({ round, queuedPause }), fixture);
    expect(textOf(element, '.break-note.queued')).toBe(
      'The break starts when the current hot seat round ends (0:40).',
    );

    clickButton(element, 'Cancel break');
    await settle(fixture);
    expect(element.querySelector<HTMLButtonElement>('.cancel-break')!.disabled).toBe(true);
    await bed.run('DELETE', '/match/break', live({ round }), fixture);
    expect(element.querySelector('.cancel-break')).toBeNull();
  });

  it('counts the break in the match down, changes it and ends it', async () => {
    const pause = { startAt: '2026-12-06T16:58:00Z', endAt: '2026-12-06T17:03:00Z', seconds: 300 };
    await create(live({ status: 'paused', pause }));
    expect(textOf(element, '.pill.yellow')).toBe('Break');
    expect(textOf(element, '.timer .label')).toBe('Break · time left');
    expect(textOf(element, '.big')).toBe('3:00');
    expect(textOf(element, '.timer .small')).toBe(
      'Match time is paused with 10:00 left. Scoring is locked during the break.',
    );
    expect(element.querySelector('.break-note')).toBeNull();
    expect(element.querySelector<HTMLButtonElement>('.start-break')!.disabled).toBe(true);
    // The match time stands still during the break
    await bed.later(10_000, fixture);
    expect(textOf(element, '.big')).toBe('2:50');
    expect(textOf(element, '.timer .small')).toContain('with 10:00 left');

    clickButton(element, '+5 min');
    expect(bed.sheet.title).toBe('Add 5 min to the break?');
    expect(bed.sheet.detail).toBe(
      `The break ends at ${time('2026-12-06T17:08:00Z')} instead of ${time('2026-12-06T17:03:00Z')}. The match continues then.`,
    );
    void bed.confirmation.confirm();
    const request = await bed.run(
      'POST',
      '/break/adjust',
      live({ status: 'paused', pause }),
      fixture,
    );
    expect(request.request.body).toEqual({ seconds: 300 });

    // Ends now at the earliest
    await show(live({ status: 'paused', pause: { ...pause, endAt: '2026-12-06T17:00:30Z' } }));
    clickButton(element, '−1 min');
    expect(bed.sheet.title).toBe('Take 1 min off the break?');
    expect(bed.sheet.detail).toContain(`ends at ${time(new Date(bed.now))}`);
    bed.confirmation.cancel();

    clickButton(element, 'End break now');
    expect(bed.sheet.title).toBe('End the break now?');
    void bed.confirmation.confirm();
    const end = await bed.run('POST', '/break/adjust', live(), fixture);
    expect(end.request.body).toEqual({ seconds: -3600 });
  });

  it('asks to end the match once all teams finished, or keeps playing', async () => {
    const prompt = refereePart({ isFinishPromptShown: true });
    await create(live({}, { referee: prompt }));
    expect(textOf(element, '.prompt .text')).toBe(
      'Every team finished, with 10:00 still on the clock. End the match now?',
    );
    clickButton(element, 'Keep playing');
    await settle(fixture);
    expect(element.querySelector<HTMLButtonElement>('.prompt .btn')!.disabled).toBe(true);
    await bed.run('POST', '/match/keep-playing', live(), fixture);
    expect(element.querySelector('.prompt')).toBeNull();

    await show(live({}, { referee: prompt }));
    element.querySelector<HTMLButtonElement>('.end-finished')!.click();
    expect(bed.sheet.detail).toContain('All teams finished with 10:00 left.');
    const ending = bed.confirmation.confirm();
    const request = await bed.run(
      'POST',
      '/match/end',
      live({ status: 'ended' }, { phase: 'matchEnded' }),
      fixture,
    );
    await ending;
    await settle(fixture);
    expect(request.request.body).toEqual({ reason: 'allFinished' });
    expect(navigate).toHaveBeenCalledWith(['/referee', eventId, 'certify']);
  });

  it('ends the match with the referee’s button, unless cancelled', async () => {
    await create();
    element.querySelector<HTMLButtonElement>('.end')!.click();
    expect(bed.sheet).toMatchObject({ title: 'End the match now?', color: 'var(--pink)' });
    expect(bed.sheet.detail).toContain('10:00 is still left.');
    bed.confirmation.cancel();
    await settle(fixture);
    expect(navigate).not.toHaveBeenCalled();

    element.querySelector<HTMLButtonElement>('.end')!.click();
    void bed.confirmation.confirm();
    const request = await bed.run(
      'POST',
      '/match/end',
      live({ status: 'ended' }, { phase: 'matchEnded' }),
      fixture,
    );
    await settle(fixture);
    expect(request.request.body).toEqual({ reason: 'referee' });
    expect(navigate).toHaveBeenCalledWith(['/referee', eventId, 'certify']);
  });

  it('shows the provisional score and the team reports', async () => {
    const teams = refereeMatch(rules).teams;
    await create(
      live({
        teams: [
          {
            ...teams[0],
            total: 210,
            rules: [
              ruleScore('r1', { reported: 3, points: 30 }),
              ruleScore('r5', { reported: 2, points: -10 }),
              ruleScore('r2', { claim: 'approved', claimTime: '2026-12-06T16:55:00Z', points: 50 }),
              ruleScore('r3', {
                claim: 'approved',
                claimTime: '2026-12-06T16:56:00Z',
                isFirst: true,
                bonus: 20,
              }),
              ruleScore('r4', { claim: 'pending' }),
            ],
          },
          {
            ...teams[1],
            teamId: blueId,
            total: 0,
            rules: [
              ruleScore('r1'),
              ruleScore('r5'),
              ruleScore('r2', { claim: 'rejected' }),
              ruleScore('r3'),
              ruleScore('r4'),
            ],
          },
        ],
      }),
    );
    expect(textsOf(element, 'app-score-line .score')).toEqual(['210', '0']);
    expect(element.querySelector('.reports')).toBeNull();
    const toggle = element.querySelector<HTMLButtonElement>('.toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    await settle(fixture);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(textOf(element, '.toggle')).toBe('Hide team reports');
    expect(textsOf(element, '.team-head')).toEqual(['Team Orange', 'Team Blue']);
    expect(textsOf(element, '.rule')).toEqual([
      'Coins collected',
      'Falls',
      'Flag captured',
      'Summit reached',
      'Summit reached · first team',
      'Finish line',
    ]);
    const cells = [...element.querySelectorAll('.report-row:not(.head-row)')].map((row) =>
      [...row.querySelectorAll<HTMLElement>('.cell')].map((cell) =>
        `${cell.className.trim()}|${textOf(cell, '.points')} ${textOf(cell, '.cell-sub')}`.trim(),
      ),
    );
    expect(cells).toEqual([
      ['cell|+30 ×3', 'cell|0 ×0'],
      ['cell negative|−10 ×2', 'cell|0 ×0'],
      [`cell|+50 Done · ${time('2026-12-06T16:55:00Z')}`, 'cell negative|0 Rejected'],
      [`cell|+30 Done · ${time('2026-12-06T16:56:00Z')}`, 'cell none|—'],
      ['cell|+20 Bonus', 'cell none|—'],
      ['cell claimed|+100 Claimed', 'cell none|—'],
    ]);
    toggle.click();
    await settle(fixture);
    expect(element.querySelector('.reports')).toBeNull();
    expect(orangeId).toBeDefined();
  });
});
