import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MockInstance } from 'vitest';
import {
  agendaBreak,
  agendaMatch,
  blueId,
  matchResult,
  orangeId,
  RefereeBed,
  refereeMatch,
  refereePart,
  refereeView,
} from '../../../testing/referee';
import { blueTeam, clickButton, settle, textOf, textsOf } from '../../../testing/team';
import { eventId, team } from '../../../testing/views';
import { EventView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { RefereeControl } from './referee-control';

describe('RefereeControl', () => {
  let bed: RefereeBed;
  let fixture: ReturnType<typeof TestBed.createComponent<RefereeControl>>;
  let element: HTMLElement;
  let navigate: MockInstance;
  let i18n: I18n;
  const time = (iso: string) => i18n.timeOfDay(iso);

  beforeEach(() => {
    bed = new RefereeBed();
    bed.signIn();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    i18n = TestBed.inject(I18n);
  });

  afterEach(() => bed.http.verify());

  const create = async (view: EventView) => {
    await bed.open(view);
    fixture = TestBed.createComponent(RefereeControl);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const show = (view: EventView) => bed.push(view, fixture);
  const button = (text: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent!.replace(/\s+/g, ' ').trim() === text,
    )!;

  // ----- Before the event -----

  describe('before the event', () => {
    const unapproved = (overrides: Partial<EventView> = {}) =>
      refereeView({
        teams: [team(), blueTeam({ isApproved: false, members: [] })],
        referee: refereePart({ startBlockedBy: 'teams.notApproved' }),
        ...overrides,
      });

    it('lists the teams to approve, and says what holds the start', async () => {
      await create(unapproved());
      expect(textOf(element, '.sub')).toBe('Friday team building · Referee');
      expect(textOf(element, 'h1')).toBe('Ready to start');
      expect(textOf(element, '.pill')).toBe('Before event');
      expect(textOf(element, '.teams .small')).toBe('0 of 2 approved');
      expect(textsOf(element, '.team-name')).toEqual(['Team Orange', 'Team Blue']);
      expect(textsOf(element, '.members')).toEqual(['2 members · Anna, Bence', 'No members yet']);
      expect(textOf(element, '.teams > .note')).toContain(
        'Match 1 can start once all teams are approved',
      );
      expect(element.querySelectorAll('.remove').length).toBe(2);
      expect(button('Start now').disabled).toBe(true);
      expect(button('Start at ' + time('2026-12-06T17:30:00Z')).disabled).toBe(true);

      await show(unapproved({ referee: refereePart({ startBlockedBy: 'teams.noMembers' }) }));
      expect(textOf(element, '.teams > .note')).toBe(
        'Every team needs at least one active member before Match 1 can start.',
      );
      await show(
        unapproved({
          teams: [
            team({
              members: [
                { id: 'm1', name: 'Anna', isActive: true, photo: null, photoConsent: false },
              ],
            }),
          ],
          referee: refereePart({ startBlockedBy: 'teams.notEnough' }),
        }),
      );
      expect(textOf(element, '.members')).toBe('1 member · Anna');
      expect(textOf(element, '.teams > .note')).toContain('At least two teams are needed');
      await show(
        unapproved({ teams: [], referee: refereePart({ startBlockedBy: 'teams.notEnough' }) }),
      );
      expect(textsOf(element, '.teams .note')[0]).toBe(
        'No teams yet. Teams join with the team QR code.',
      );

      await show(refereeView());
      expect(textOf(element, '.teams .small')).toBe('2 of 2 approved');
      expect(textOf(element, '.teams > .note')).toContain('All teams approved');
      expect(element.querySelector('.remove')).toBeNull();
      expect(textsOf(element, '.approve.on')).toEqual(['Approved', 'Approved']);
      expect(button('Start now').disabled).toBe(false);
    });

    it('approves a team with a tap, and withdraws the approval', async () => {
      await create(unapproved());
      const approve = element.querySelector<HTMLButtonElement>(
        '[aria-label="Approve Team Orange"]',
      )!;
      expect(approve.getAttribute('aria-pressed')).toBe('false');
      approve.click();
      await settle(fixture);
      expect(approve.disabled).toBe(true);
      const approved = refereeView({
        teams: [team({ isApproved: true }), blueTeam({ isApproved: false })],
      });
      const request = await bed.run('PUT', `/teams/${orangeId}/approval`, approved, fixture);
      expect(request.request.body).toEqual({ approved: true });
      const withdraw = element.querySelector<HTMLButtonElement>(
        '[aria-label="Withdraw approval of Team Orange"]',
      )!;
      expect(withdraw.disabled).toBe(false);
      withdraw.click();
      const withdrawn = await bed.run('PUT', `/teams/${orangeId}/approval`, unapproved(), fixture);
      expect(withdrawn.request.body).toEqual({ approved: false });
    });

    it('removes a team after the slide', async () => {
      await create(unapproved());
      element.querySelector<HTMLButtonElement>('[aria-label="Remove Team Orange"]')!.click();
      expect(bed.sheet.title).toBe('Remove Team Orange?');
      expect(bed.sheet.detail).toContain('The team and its 2 members leave the event');
      expect(bed.sheet.slideLabel).toBe('Slide to remove the team');
      void bed.confirmation.confirm();
      await bed.run(
        'DELETE',
        `/teams/${orangeId}`,
        unapproved({ teams: [blueTeam({ isApproved: false })] }),
        fixture,
      );
      element.querySelector<HTMLButtonElement>('[aria-label="Remove Team Blue"]')!.click();
      expect(bed.sheet.detail).toContain('The team and its member leave the event');
      bed.confirmation.cancel();
    });

    it('starts the first match now, or at its time', async () => {
      await create(refereeView());
      const start = time('2026-12-06T17:30:00Z');
      expect(textOf(element, '.up-next .small')).toBe('20 min');
      expect(textOf(element, '.next-title')).toBe('Match 1 · Quick race');
      expect(textOf(element, '.next-sub')).toBe(
        `Hot seat · spies · 60 s rounds · scheduled ${start}`,
      );
      clickButton(element, 'Start now');
      expect(bed.sheet).toMatchObject({
        title: 'Start Match 1 now?',
        slideLabel: 'Slide to start Match 1',
        color: 'var(--green)',
      });
      expect(bed.sheet.detail).toContain('The event starts');
      void bed.confirmation.confirm();
      // The page shows the live match from here; back on this screen for the next case
      await bed.run('POST', '/match/start', refereeView(), fixture);

      clickButton(element, `Start at ${start}`);
      expect(bed.sheet.title).toBe(`Start Match 1 at ${start}?`);
      expect(bed.sheet.detail).toContain('It starts automatically at that time');
      void bed.confirmation.confirm();
      const [next, pause] = refereeView().agenda;
      const scheduled = refereeView({
        agenda: [{ ...next, startAtSchedule: true, scheduledStart: '2026-12-06T17:30:00Z' }, pause],
      });
      const request = await bed.run('PUT', '/match/start-at-schedule', scheduled, fixture);
      expect(request.request.body).toEqual({ on: true });
      expect(textOf(element, '.scheduled')).toBe(`Starts automatically at ${start} · in 30:00`);

      clickButton(element, 'Cancel schedule');
      await settle(fixture);
      expect(button('Cancel schedule').disabled).toBe(true);
      const cancel = await bed.run('PUT', '/match/start-at-schedule', refereeView(), fixture);
      expect(cancel.request.body).toEqual({ on: false });
      expect(element.querySelector('.scheduled')).toBeNull();
    });

    it('says when a match set to start at schedule starts if the time has passed', async () => {
      const [upcoming, pause] = refereeView().agenda;
      const next = { ...upcoming, start: '2026-12-06T16:50:00Z' };
      await create(refereeView({ agenda: [{ ...next, startAtSchedule: true }, pause] }));
      expect(textOf(element, '.scheduled')).toBe(`Starts automatically at ${time(next.start)}`);
      await show(refereeView({ agenda: [next, pause] }));
      clickButton(element, `Start at ${time(next.start)}`);
      expect(bed.sheet.detail).toBe('Its time has passed, so it starts right away.');
      bed.confirmation.cancel();
    });

    it('has nothing to start without a match on the agenda', async () => {
      await create(refereeView({ agenda: [] }));
      expect(element.querySelector('.up-next')).toBeNull();
      expect(textOf(element, '.teams > .note')).toContain('All teams approved');
    });

    it('lists the agenda, with a link to edit it, and signs out', async () => {
      await create(refereeView());
      expect(textsOf(element, '.item .item-title')).toEqual([
        'Match 1 · Quick race',
        'Break · 10 min',
      ]);
      expect(textsOf(element, '.item-status')).toEqual(['Next', '10 min']);
      expect(element.querySelector('.item.current')).not.toBeNull();
      expect(element.querySelector('a.edit')!.getAttribute('href')).toBe('/agenda');
      clickButton(element, 'Sign out');
      expect(bed.sessions.token('referee', eventId)).toBeNull();
      expect(navigate).toHaveBeenCalledWith(['/referee', eventId, 'sign-in']);
    });

    it('says when the agenda editor has unsaved changes on this phone', async () => {
      const view = refereeView();
      const draft = (removed: string[]) =>
        localStorage.setItem(
          `gameboard.referee.agenda.${eventId}`,
          JSON.stringify({ order: null, removed, durations: {}, added: [], included: {} }),
        );
      // A draft with nothing left to save (another phone saved it meanwhile)
      draft(['gone']);
      await create(view);
      expect(element.querySelector('.unsaved')).toBeNull();
      fixture.destroy();

      draft([view.agenda[1].id]);
      await create(view);
      expect(textOf(element, 'a.unsaved')).toBe(
        'Unsaved agenda changes · open to save or discard them',
      );
      expect(element.querySelector('a.unsaved')!.getAttribute('href')).toBe('/agenda');
      await show(refereeView({ phase: 'finished', finishedAt: '2026-12-06T18:00:00Z' }));
      expect(element.querySelector('.unsaved')).toBeNull();
    });
  });

  // ----- The ended match -----

  describe('after a match', () => {
    const agenda = [
      agendaMatch('i1', 1, 'ended'),
      agendaBreak('i2', 'next'),
      agendaMatch('i3', 2, 'upcoming'),
    ];
    const ended = (overrides = {}, viewOverrides: Partial<EventView> = {}) =>
      refereeView({
        phase: 'matchEnded',
        agenda,
        match: refereeMatch([], {
          status: 'ended',
          endedAt: '2026-12-06T16:58:00Z',
          endReason: 'referee',
          timeLeftSeconds: 120,
          teams: refereeMatch([]).teams.map((line, index) => ({
            ...line,
            total: index ? 300 : 485,
          })),
          ...overrides,
        }),
        ...viewOverrides,
      });

    it('leads to the certification, and resumes a match ended by mistake', async () => {
      await create(ended());
      expect(textOf(element, 'h1')).toBe('Match 1 ended');
      expect(textOf(element, '.pill')).toBe('Not certified');
      expect(element.querySelector('.pill.yellow')).not.toBeNull();
      expect(textOf(element, '.card .label')).toBe('Match 1 · reported score');
      expect(textsOf(element, 'app-score-line .score')).toEqual(['485', '300']);
      expect(element.querySelector('app-score-line.long')).toBeNull();
      expect(element.querySelector('a.certify')!.getAttribute('href')).toBe('/certify');
      expect(textOf(element, '.card .note')).toBe(
        `Match time stopped at ${time('2026-12-06T16:58:00Z')} and team scoring is locked. The next break starts automatically once you certify.`,
      );
      expect(textOf(element, '.next-title')).toBe('Break');
      expect(textOf(element, '.next-sub')).toBe(
        `Starts when you certify · ends at ${time(agenda[1].end)}`,
      );
      expect(textOf(element, '.up-next .small')).toBe('10 min');
      expect(textOf(element, '.after')).toBe(
        'The break starts automatically when you certify the results.',
      );
      expect(textsOf(element, '.item-status')).toEqual(['Not certified', 'Next', '20 min']);

      clickButton(element, 'Resume match');
      await settle(fixture);
      expect(button('Resume match').disabled).toBe(true);
      await bed.run('POST', '/match/resume', ended(), fixture);
      expect(button('Resume match').disabled).toBe(false);

      clickButton(element, 'Abandon match…');
      expect(bed.sheet.title).toBe('Abandon Match 1?');
      bed.confirmation.cancel();
    });

    it('offers time to resume when the time ran out, and says when the next match waits', async () => {
      await create(
        ended(
          { endReason: 'timeUp', timeLeftSeconds: 0 },
          { agenda: [agendaMatch('i1', 1, 'ended'), agendaMatch('i3', 2, 'next')] },
        ),
      );
      expect(textOf(element, '.card .note')).toBe(
        `Match time stopped at ${time('2026-12-06T16:58:00Z')} and team scoring is locked.`,
      );
      expect(textOf(element, '.card .small')).toBe(
        'The time ran out. Add time to resume the match:',
      );
      expect(element.querySelector('.btn.compact')).toBeNull();
      expect(textOf(element, '.next-sub')).toBe('Hot seat · spies · 60 s rounds');
      expect(textOf(element, '.after')).toBe('You can start it once you certify the results.');
      clickButton(element, '+5 min');
      expect(bed.sheet.title).toBe('Resume with 5 min?');
      bed.confirmation.cancel();
    });

    it('offers overtime or the draw on a tie', async () => {
      await create(
        ended({
          isTiePending: true,
          endReason: 'timeUp',
          timeLeftSeconds: 0,
          teams: refereeMatch([]).teams.map((line) => ({ ...line, total: 400 })),
        }),
      );
      expect(element.querySelector('.card.tie')).not.toBeNull();
      expect(textOf(element, '.tie-label')).toBe('Time is up · it’s a tie');
      expect(textOf(element, '.card .text')).toBe(
        'Both teams have 400 points. Add overtime to break the tie, or certify the match as a draw.',
      );
      expect(textsOf(element, '.overtime')).toEqual(['+2 min overtime', '+5 min overtime']);
      expect(element.querySelector('a.certify')).toBeNull();
      expect(element.querySelector('a.btn')!.getAttribute('href')).toBe('/certify');
      clickButton(element, '+2 min overtime');
      expect(bed.sheet.title).toBe('Add 2 min overtime?');
      bed.confirmation.cancel();
    });

    it('shows nothing up next after the last match', async () => {
      await create(ended({}, { agenda: [agendaMatch('i1', 1, 'ended')] }));
      expect(element.querySelector('.up-next')).toBeNull();
    });
  });

  // ----- The break -----

  describe('in a break', () => {
    const agenda = [
      agendaMatch('i1', 1, 'done', { result: matchResult(485, 300) }),
      agendaBreak('i2', 'running', { start: '2026-12-06T16:55:00Z', end: '2026-12-06T17:05:00Z' }),
      agendaMatch('i3', 2, 'next', { start: '2026-12-06T17:05:00Z' }),
    ];
    const inBreak = (overrides: Partial<EventView> = {}) =>
      refereeView({
        phase: 'break',
        agenda,
        break: {
          itemId: 'i2',
          startedAt: '2026-12-06T16:55:00Z',
          endsAt: '2026-12-06T17:05:00Z',
          seconds: 600,
        },
        match: refereeMatch([], { status: 'certified' }),
        ...overrides,
      });

    it('counts the break down, and changes its length after the slide', async () => {
      await create(inBreak());
      expect(textOf(element, 'h1')).toBe('Break');
      expect(textOf(element, '.card .big')).toBe('5:00');
      expect(textOf(element, '.card .small')).toBe(
        `10:00 break · ends at ${time('2026-12-06T17:05:00Z')}`,
      );
      expect(textOf(element, '.card .note')).toContain('until you start Match 2');
      expect(textOf(element, '.next-sub')).toBe(
        'Hot seat · spies · 60 s rounds · starting it ends the break',
      );
      expect(textsOf(element, '.item-status')).toEqual(['485 : 300', 'Now', 'Next']);
      expect(element.querySelector<HTMLElement>('.small-dot')!.style.background).toBe(
        'rgb(255, 138, 61)',
      );

      clickButton(element, '+5 min');
      expect(bed.sheet.title).toBe('Add 5 min to the break?');
      expect(bed.sheet.detail).toBe(
        `The break ends at ${time('2026-12-06T17:10:00Z')} instead of ${time('2026-12-06T17:05:00Z')}. The rest of the agenda moves too.`,
      );
      expect(bed.sheet.slideLabel).toBe('Slide to add 5 min');
      void bed.confirmation.confirm();
      const request = await bed.run('POST', '/break/adjust', inBreak(), fixture);
      expect(request.request.body).toEqual({ seconds: 300 });

      clickButton(element, '−1 min');
      expect(bed.sheet.title).toBe('Take 1 min off the break?');
      expect(bed.sheet.slideLabel).toBe('Slide to remove 1 min');
      bed.confirmation.cancel();

      // A break which ends within the minute ends now at the earliest
      await bed.later(270_000, fixture);
      clickButton(element, '−1 min');
      expect(bed.sheet.detail).toContain(`ends at ${time('2026-12-06T17:04:30Z')}`);
      bed.confirmation.cancel();
    });

    it('says when the next match starts at schedule, and starts it early', async () => {
      const scheduled = [
        agenda[0],
        agenda[1],
        { ...agenda[2], startAtSchedule: true, scheduledStart: '2026-12-06T17:05:00Z' },
      ];
      await create(inBreak({ agenda: scheduled }));
      expect(textOf(element, '.card .note')).toBe(
        'Match 2 starts automatically when the time is up.',
      );
      clickButton(element, '+1 min');
      expect(bed.sheet.detail).toContain('and Match 2 starts automatically then');
      bed.confirmation.cancel();
      clickButton(element, 'Start now');
      expect(bed.sheet.detail).toBe(
        'This ends the break early (5:00 left). The big screen and the team controllers switch to the match.',
      );
      bed.confirmation.cancel();
    });

    it('finishes the event in a break after the last match, without waiting for its end', async () => {
      const abandoned = agendaMatch('i1', 1, 'abandoned', {
        result: { ...matchResult(485, 300), isAbandoned: true, winners: [] },
      });
      await create(inBreak({ agenda: [abandoned, agenda[1]] }));
      expect(textsOf(element, '.card .note')).toEqual([
        'No match is left: finish the event now (this ends the break), or add a match in the agenda first to keep playing.',
      ]);
      expect(element.querySelector('.up-next')).toBeNull();
      clickButton(element, '+1 min');
      expect(bed.sheet.detail).toContain('The break ends at');
      bed.confirmation.cancel();

      clickButton(element, 'Finish event');
      expect(bed.sheet.title).toBe('Finish the event?');
      void bed.confirmation.confirm();
      await bed.run(
        'POST',
        '/finish',
        refereeView({ phase: 'finished', agenda: [abandoned, agenda[1]], finishedAt: '2026-12-06T17:00:00Z' }),
        fixture,
      );
      expect(textOf(element, 'h1')).toBe('Event finished');
    });
  });

  // ----- Waiting for the next match -----

  it('waits for the referee to start the next match', async () => {
    await create(
      refereeView({
        phase: 'waitingForMatch',
        agenda: [
          agendaMatch('i1', 1, 'done', { result: matchResult(400, 400) }),
          agendaMatch('i3', 2, 'next'),
        ],
        match: refereeMatch([], { status: 'certified' }),
      }),
    );
    expect(textOf(element, 'h1')).toBe('Starting soon');
    expect(element.querySelector('.pill.yellow')).not.toBeNull();
    expect(textOf(element, '.card .text')).toContain('Start Match 2 when the teams are ready');
    expect(textsOf(element, '.item-status')).toEqual(['400 : 400', 'Next']);
    expect(element.querySelector('.small-dot')).toBeNull();
    clickButton(element, 'Start now');
    expect(bed.sheet.detail).toBe('The big screen and the team controllers switch to the match.');
    bed.confirmation.cancel();
  });

  // ----- All played, finished, revealed -----

  describe('at the end', () => {
    const played = [
      agendaMatch('i1', 1, 'done', { result: matchResult(485, 300) }),
      agendaBreak('i2', 'done'),
      agendaMatch('i3', 2, 'abandoned', {
        result: matchResult(0, 0, { isAbandoned: true, winners: [] }),
      }),
      agendaMatch('i4', 3, 'excluded', { result: matchResult(10, 20) }),
      // An abandoned match which was replayed
      agendaMatch('i5', 4, 'excluded', {
        result: matchResult(0, 0, { isAbandoned: true, winners: [] }),
      }),
    ];
    const atEnd = (
      phase: EventView['phase'],
      orange: number,
      blue: number,
      overrides: Partial<EventView> = {},
    ) =>
      refereeView({
        phase,
        agenda: played,
        teams: [team({ isApproved: true, total: orange }), blueTeam({ total: blue })],
        match: refereeMatch([], { status: 'certified' }),
        ...overrides,
      });

    it('finishes the event once every match is played', async () => {
      await create(atEnd('allPlayed', 1485, 1300));
      expect(textOf(element, 'h1')).toBe('All matches played');
      expect(element.querySelector('.pill.green')).not.toBeNull();
      expect(textsOf(element, 'app-score-line .score')).toEqual(['1,485', '1,300']);
      // Four digits: the names wrap between their words rather than end with "…"
      expect(element.querySelector('app-score-line.long')).not.toBeNull();
      expect(textOf(element, '.card .status')).toBe('Team Orange wins the event by 185');
      expect(textsOf(element, '.item-status')).toEqual([
        '485 : 300',
        'Done',
        'Abandoned',
        'Excluded',
        'Abandoned',
      ]);
      expect(element.querySelectorAll('.item.past').length).toBe(5);
      expect(element.querySelector('.up-next')).toBeNull();
      clickButton(element, 'Finish event');
      expect(bed.sheet.title).toBe('Finish the event?');
      void bed.confirmation.confirm();
      await bed.run(
        'POST',
        '/finish',
        atEnd('finished', 1485, 1300, { finishedAt: '2026-12-06T17:00:00Z' }),
        fixture,
      );
      expect(textOf(element, '.card .status.green')).toContain('Event finished');
      expect(element.querySelector('a.edit')).toBeNull();
    });

    it('reveals the winner, in the winner’s color', async () => {
      await create(atEnd('finished', 1300, 1485, { finishedAt: '2026-12-06T17:00:00Z' }));
      expect(textOf(element, '.card > .status')).toBe('Team Blue wins the event by 185');
      expect(element.querySelector<HTMLElement>('.action')!.style.background).toBe(
        'rgb(61, 165, 255)',
      );
      clickButton(element, 'Reveal the winner');
      expect(bed.sheet).toMatchObject({ title: 'Reveal the winner?', color: '#3DA5FF' });
      void bed.confirmation.confirm();
      await bed.run(
        'POST',
        '/reveal',
        atEnd('revealed', 1300, 1485, {
          finishedAt: '2026-12-06T17:00:00Z',
          winnerRevealedAt: '2026-12-06T17:00:00Z',
        }),
        fixture,
      );
      expect(textOf(element, 'h1')).toBe('Winner revealed');
      expect(textOf(element, '.revealed')).toBe('Winner revealed on the big screen');
      expect(element.querySelector('a.results')!.getAttribute('href')).toBe(`/screen/${eventId}`);
    });

    it('celebrates both teams on a tie', async () => {
      await create(atEnd('finished', 1400, 1400, { finishedAt: '2026-12-06T17:00:00Z' }));
      expect(textOf(element, '.card > .status')).toBe('It’s a tie: both teams win the event');
      expect(element.querySelector<HTMLElement>('.action')!.style.background).toBe('');
      clickButton(element, 'Reveal the winner');
      expect(bed.sheet.color).toBeUndefined();
      bed.confirmation.cancel();
    });

    it('cannot edit the agenda of an archived event', async () => {
      await create(atEnd('allPlayed', 1, 0, { archivedAt: '2026-12-06T17:00:00Z' }));
      expect(element.querySelector('a.edit')).toBeNull();
    });
  });

  it('shows a running item of the agenda', async () => {
    await create(
      refereeView({
        phase: 'matchEnded',
        agenda: [agendaMatch('i1', 1, 'running')],
        match: refereeMatch([], {
          status: 'ended',
          endedAt: '2026-12-06T16:58:00Z',
          endReason: 'referee',
        }),
      }),
    );
    expect(textOf(element, '.item-status.now')).toBe('Now');
    expect(blueId).toBeDefined();
  });
});
