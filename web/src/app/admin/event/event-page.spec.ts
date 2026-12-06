import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MockInstance } from 'vitest';
import { GameDocument } from '../../core/api/library';
import { AgendaItemView, EventView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { AdminBed, gameDocument, later, offline, refusal } from '../../../testing/admin';
import { agendaBreak, agendaMatch, matchResult } from '../../../testing/referee';
import { blueTeam, clickButton, settle, textOf, textsOf } from '../../../testing/team';
import { eventId, eventView, team } from '../../../testing/views';
import { AddPanel } from '../agenda/add-panel';
import { AgendaList } from '../agenda/agenda-list';
import { EventDetails } from '../agenda/event-details';
import { RulesOverlay } from '../agenda/rules-overlay';
import { EventPage, shownTimeoutMs } from './event-page';

/** The match's own copy of its game, as the admin view has it. */
const quickRace = (overrides: Partial<GameDocument> = {}) =>
  gameDocument({ id: 'g1', name: 'Quick race', matchLength: '00:20:00', ...overrides });

/** The admin view of the sample event before it started. */
function plannedView(overrides: Partial<EventView> = {}): EventView {
  const view = eventView();
  return eventView({
    role: 'admin',
    teams: [team({ isApproved: true }), blueTeam({ isPinSet: false })],
    agenda: [{ ...view.agenda[0], source: quickRace() }, view.agenda[1]],
    ...overrides,
  });
}

/** The admin view of the sample event in its first break: match 1 played, match 2 and a break to come. */
function runningView(overrides: Partial<EventView> = {}, agenda: AgendaItemView[] = []): EventView {
  return plannedView({
    phase: 'break',
    isRefereePinSet: true,
    agenda: agenda.length
      ? agenda
      : [
          agendaMatch('i1', 1, 'done', {
            start: '2026-12-06T16:30:00Z',
            result: matchResult(120, 80),
            source: quickRace(),
          }),
          agendaBreak('i2', 'running', { start: '2026-12-06T16:50:00Z' }),
          agendaMatch('i3', 2, 'next', { start: '2026-12-06T17:05:00Z', source: quickRace() }),
          agendaBreak('i4', 'upcoming', { start: '2026-12-06T17:25:00Z' }),
        ],
    estimatedEnd: '2026-12-06T17:35:00Z',
    ...overrides,
  });
}

/** `HH:MM` of `time` in this computer's time zone. */
function hhmm(time: string): string {
  const date = new Date(time);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

describe('EventPage', () => {
  let bed: AdminBed;
  let fixture: ReturnType<typeof TestBed.createComponent<EventPage>>;
  let element: HTMLElement;
  let navigate: MockInstance;
  let i18n: I18n;
  const url = `/api/admin/events/${eventId}`;

  beforeEach(() => {
    bed = new AdminBed();
    navigate = vi.spyOn(bed.router, 'navigate').mockResolvedValue(true);
    i18n = TestBed.inject(I18n);
    bed.api.on('GET /api/admin/games', [
      gameDocument(),
      gameDocument({ id: 'g-quiz', name: 'Quiz' }),
    ]);
  });

  afterEach(() => element.remove());

  const create = async (view: EventView | null, rules?: string) => {
    if (view) bed.hubs.autoJoin = [view];
    fixture = TestBed.createComponent(EventPage);
    fixture.componentRef.setInput('event', eventId);
    if (rules) fixture.componentRef.setInput('rules', rules);
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const tap = async (text: string, root: HTMLElement = element) => {
    clickButton(root, text);
    await settle(fixture);
  };
  const press = async (label: string) => {
    element.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click();
    await settle(fixture);
  };
  const child = <T>(type: new (...args: never[]) => T): T =>
    fixture.debugElement.query(By.directive(type)).componentInstance as T;
  const list = () => child(AgendaList);
  const details = () => child(EventDetails);
  const changed = () => settle(fixture);
  const titles = () => textsOf(element, 'app-agenda-list .title');
  const button = (text: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent!.trim() === text,
    );
  const commands = (request: string) => bed.api.sent(request);
  const dialog = () => element.querySelector<HTMLElement>('[role=dialog]')!;

  describe('unlocked', () => {
    beforeEach(() => bed.unlock());

    it('follows the event live with the admin session, and shows the loading note meanwhile', async () => {
      await create(null);
      expect(bed.hubs.last.token).toBe('admin-token');
      expect(textOf(element, '.loading')).toBe('Loading…');
      expect(textOf(element, 'h1')).toBe('');
      bed.hubs.last.connect(plannedView());
      await settle(fixture);
      expect(bed.hubs.last.joins[0]).toEqual(['Join', eventId, 'admin']);
      expect(textOf(element, 'h1')).toBe('Friday team building');
    });

    it('shows a planned event and saves its details', async () => {
      await create(plannedView());
      const planned = plannedView().plannedStart;
      expect(textOf(element, '.sub')).toBe(
        `Not started · planned for ${i18n.date(planned)}, ${i18n.timeOfDay(planned)}`,
      );
      expect(element.querySelector('.sub.green')).toBeNull();
      expect(textOf(element, 'a.btn-primary')).toBe('Open welcome screen');
      expect(element.querySelector('a.btn-primary')!.getAttribute('href')).toBe(
        `/screen/${eventId}`,
      );
      expect(details().time()).toBe(hhmm(planned));
      expect(details().timeLocked()).toBe(false);
      expect(textsOf(element, '.person-name')).toEqual(['Team Orange', 'Team Blue', 'Referee']);
      expect(textsOf(element, '.person-note')).toEqual([
        '1 member · PIN set',
        'PIN reset · waiting for a phone to set a new one',
        'No PIN yet · the first phone that opens the referee link sets it',
      ]);
      expect(textsOf(element, '.person-note.waiting').length).toBe(2);
      expect(
        [...element.querySelectorAll<HTMLButtonElement>('.person button')].map((b) => b.disabled),
      ).toEqual([false, true, true]);
      expect(titles()).toEqual(['Match 1 · Quick race', 'Break · 10 min']);
      expect(textOf(element, '.agenda-note')).toContain('Changes here show on the big screen');
      expect(button('Save')!.disabled).toBe(true);

      details().nameChange.emit(' Friday cup ');
      details().descriptionChange.emit('Pizza');
      details().timeChange.emit('18:15');
      await changed();
      expect(textOf(element, '.dirty')).toBe('Unsaved changes');
      bed.api.on(`PUT ${url}/details`, 5);
      await tap('Save');
      const [put] = commands(`PUT ${url}/details`);
      const expected = new Date(planned);
      expected.setHours(18, 15, 0, 0);
      expect(put.body).toEqual({
        name: 'Friday cup',
        description: 'Pizza',
        plannedStart: expected.toISOString(),
      });
      expect(put.options).toEqual({ token: 'admin-token', requestId: expect.any(String) });
      expect(commands(`POST ${url}/agenda`)).toEqual([]);

      // Once the live view shows it, the details start over
      await bed.push(
        plannedView({
          version: 5,
          name: 'Friday cup',
          description: 'Pizza',
          plannedStart: expected.toISOString(),
        }),
        fixture,
      );
      expect(element.querySelector('.dirty')).toBeNull();
      expect(textOf(element, '.saved')).toBe('Saved · the big screen is updated');
      expect(details().name()).toBe('Friday cup');
      details().nameChange.emit('Friday');
      await changed();
      expect(element.querySelector('.saved')).toBeNull();
    });

    it('edits the agenda of a running event', async () => {
      await create(runningView());
      const started = '2026-12-06T16:30:00Z';
      expect(textOf(element, '.sub.green')).toBe(
        `Running · started ${i18n.date(started)}, ${i18n.timeOfDay(started)} · played and running items are locked`,
      );
      expect(textOf(element, 'a.btn-primary')).toBe('Open scoreboard');
      expect(details().time()).toBe(hhmm(started));
      expect(details().timeLocked()).toBe(true);
      expect(details().timeLabel()).toBe('agendaEditor.startedAt');
      expect(titles()).toEqual([
        'Match 1 · Quick race',
        'Break · 10 min',
        'Match 2 · Quick race',
        'Break · 10 min',
      ]);
      expect(textsOf(element, 'app-agenda-list .sub')).toEqual([
        'Team Orange won · 120 : 80',
        'Running',
        'Hot seat · 60 s · spies · 20 min',
      ]);
      expect(textsOf(element, '.chip.now')).toEqual(['Now']);
      expect(textsOf(element, 'app-agenda-list .time')).toEqual([
        i18n.timeOfDay(started),
        i18n.timeOfDay('2026-12-06T16:50:00Z'),
        i18n.timeOfDay('2026-12-06T17:05:00Z'),
        i18n.timeOfDay('2026-12-06T17:25:00Z'),
      ]);
      expect(textOf(element, '.agenda-summary')).toBe(
        `2 matches · 2 breaks · ${i18n.timeOfDay(started)} – ${i18n.timeOfDay('2026-12-06T17:35:00Z')} approx.`,
      );

      list().moved.emit({ from: 1, to: 0 });
      list().resized.emit({ id: 'i4', seconds: 900 });
      list().resized.emit({ id: 'i3', seconds: 1500 });
      await changed();
      child(AddPanel).addBreak.emit(300);
      child(AddPanel).addMatch.emit(gameDocument({ id: 'g-quiz', name: 'Quiz' }));
      await changed();
      const added = titles();
      expect(added).toEqual([
        'Match 1 · Quick race',
        'Break · 10 min',
        'Break · 15 min',
        'Match 2 · Quick race',
        'Break · 5 min',
        'Match 3 · Quiz',
      ]);
      // The added break goes again; the match of the agenda too
      const ids = fixture.debugElement
        .query(By.directive(AgendaList))
        .componentInstance.rows()
        .map((row: { id: string }) => row.id);
      list().removed.emit(ids[4]);
      list().removed.emit('i4');
      await changed();
      expect(titles()).toEqual([
        'Match 1 · Quick race',
        'Break · 10 min',
        'Match 2 · Quick race',
        'Match 3 · Quiz',
      ]);

      bed.api.on(`POST ${url}/agenda`, 9);
      await tap('Save');
      const [post] = commands(`POST ${url}/agenda`);
      const ops = (post.body as { changes: { op: string; itemId: string }[] }).changes;
      expect(ops.map((change) => `${change.op} ${change.itemId}`)).toEqual([
        'remove i4',
        `addMatch ${ids[5]}`,
        'game i3',
        `game ${ids[5]}`,
      ]);
      expect(commands(`PUT ${url}/details`)).toEqual([]);
    });

    it('waits for the live view a while, then forgets the saved draft anyway', async () => {
      const timers = vi.spyOn(window, 'setTimeout');
      await create(runningView());
      list().removed.emit('i4');
      await changed();
      bed.api.on(`POST ${url}/agenda`, 50);
      await tap('Save');
      expect(titles().length).toBe(3);
      // Changes made after the save are kept
      details().descriptionChange.emit('Later');
      await changed();
      const fallback = timers.mock.calls.find(([, ms]) => ms === shownTimeoutMs)![0] as () => void;
      fallback();
      await changed();
      expect(titles().length).toBe(4);
      expect(textOf(element, '.dirty')).toBe('Unsaved changes');
      expect(details().description()).toBe('Later');
    });

    it('settles the draft once: the live view first, the time limit then finds nothing to do', async () => {
      const timers = vi.spyOn(window, 'setTimeout');
      const view = runningView();
      await create(view);
      list().removed.emit('i4');
      await changed();
      bed.api.on(`POST ${url}/agenda`, 2);
      await tap('Save');
      list().removed.emit('i3');
      await changed();
      await bed.push(runningView({}, view.agenda.slice(0, 3)), fixture);
      // The change made after the save stays
      expect(titles().length).toBe(2);
      expect(textOf(element, '.dirty')).toBe('Unsaved changes');
      const fallback = timers.mock.calls.find(([, ms]) => ms === shownTimeoutMs)![0] as () => void;
      fallback();
      await changed();
      expect(titles().length).toBe(2);
    });

    it('saves the details and the agenda together', async () => {
      await create(runningView());
      details().nameChange.emit('Friday cup');
      list().removed.emit('i4');
      await changed();
      bed.api.on(`PUT ${url}/details`, 3).on(`POST ${url}/agenda`, 4);
      await tap('Save');
      // Only the changed details are sent
      expect(commands(`PUT ${url}/details`)[0].body).toEqual({ name: 'Friday cup' });
      expect(commands(`POST ${url}/agenda`).length).toBe(1);
      await bed.push(runningView({ version: 4, name: 'Friday cup' }), fixture);
      expect(element.querySelector('.dirty')).toBeNull();
      expect(titles().length).toBe(4);
    });

    it('keeps the details another window saves meanwhile, and sends only its own', async () => {
      await create(plannedView());
      details().descriptionChange.emit('Edited in this window.');
      await changed();
      // Another window renames the event: the untouched name follows it
      await bed.push(plannedView({ name: 'Friday team building (A)' }), fixture);
      expect(details().name()).toBe('Friday team building (A)');
      expect(details().description()).toBe('Edited in this window.');
      bed.api.on(`PUT ${url}/details`, 200);
      await tap('Save');
      expect(commands(`PUT ${url}/details`)[0].body).toEqual({
        description: 'Edited in this window.',
      });
      await bed.push(
        plannedView({
          version: 200,
          name: 'Friday team building (A)',
          description: 'Edited in this window.',
        }),
        fixture,
      );
      expect(element.querySelector('.dirty')).toBeNull();
      // A change back to the live value is no change
      details().nameChange.emit('Friday team buildin');
      details().nameChange.emit('Friday team building (A)');
      await changed();
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('drops a new start time once the first match started', async () => {
      await create(plannedView());
      details().timeChange.emit('18:15');
      await changed();
      expect(details().time()).toBe('18:15');
      await bed.push(runningView(), fixture);
      expect(details().time()).toBe(hhmm('2026-12-06T16:30:00Z'));
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('sends the same change again as a new command once the first one ran', async () => {
      await create(plannedView());
      details().nameChange.emit('Friday cup');
      await changed();
      bed.api.on(`PUT ${url}/details`, 200);
      await tap('Save');
      await bed.push(plannedView({ version: 200, name: 'Friday cup' }), fixture);
      // Another window renames it back; this one saves its name again
      await bed.push(plannedView({ name: 'Friday team building' }), fixture);
      details().nameChange.emit('Friday cup');
      await changed();
      await tap('Save');
      const [first, second] = commands(`PUT ${url}/details`);
      expect(second.body).toEqual(first.body);
      expect(second.options!.requestId).not.toBe(first.options!.requestId);
    });

    it('spans the agenda as the big screen does', async () => {
      // A planned start which passed: the first match starts now
      await create(
        plannedView({
          plannedStart: '2026-12-06T16:30:00Z',
          agenda: plannedView().agenda.map((item, index) => ({
            ...item,
            start: index ? '2026-12-06T16:50:00Z' : '2026-12-06T16:30:00Z',
          })),
        }),
      );
      const time = (at: string) => i18n.timeOfDay(at);
      expect(textOf(element, '.agenda-summary')).toBe(
        `1 match · 1 break · ${time('2026-12-06T17:00:00Z')} – ${time('2026-12-06T17:30:00Z')} approx.`,
      );
      // A finished event ends when it finished, whatever the clock says
      await bed.push(runningView({ finishedAt: '2026-12-06T17:20:00Z' }), fixture);
      expect(textOf(element, '.agenda-summary')).toBe(
        `2 matches · 2 breaks · ${time('2026-12-06T16:30:00Z')} – ${time('2026-12-06T17:20:00Z')} approx.`,
      );
      // Nothing left on the agenda: it starts and ends now
      await bed.push(plannedView({ agenda: [], estimatedEnd: '2026-12-06T16:30:00Z' }), fixture);
      expect(textOf(element, '.agenda-summary')).toBe(
        `0 matches · 0 breaks · ${time('2026-12-06T17:00:00Z')} – ${time('2026-12-06T17:00:00Z')} approx.`,
      );
    });

    it('forgets the saved draft at once when the answer has no revision', async () => {
      await create(runningView());
      list().removed.emit('i4');
      await changed();
      bed.api.on(`POST ${url}/agenda`, null);
      await tap('Save');
      expect(titles().length).toBe(4);
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('discards the changes', async () => {
      await create(runningView());
      details().nameChange.emit('Changed');
      list().removed.emit('i4');
      await changed();
      await tap('Discard');
      expect(titles().length).toBe(4);
      expect(details().name()).toBe('Friday team building');
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('says what the server would refuse', async () => {
      await create(runningView());
      details().nameChange.emit('  ');
      await changed();
      await tap('Save');
      expect(textOf(element, '.banner.error')).toBe('The event needs a name.');
      details().nameChange.emit('Friday');
      await changed();
      expect(element.querySelector('.banner.error')).toBeNull();
    });

    it('edits the rules of an upcoming match, and opens the one which cannot be saved', async () => {
      await create(runningView(), 'i3');
      expect(textOf(dialog(), 'h2')).toBe('Rules of Match 2 · Quick race');
      expect(child(RulesOverlay).savedRules()).toEqual(new Set(['r-summit', 'r-coins']));
      child(RulesOverlay).gameChange.emit(quickRace({ name: '' }));
      await changed();
      await tap('Done', dialog());
      expect(navigate).toHaveBeenLastCalledWith(
        [],
        expect.objectContaining({ queryParams: { rules: null } }),
      );
      fixture.componentRef.setInput('rules', undefined);
      await settle(fixture);

      await tap('Save');
      expect(textOf(element, '.banner.error')).toBe('The game needs a name.');
      expect(navigate).toHaveBeenLastCalledWith(
        [],
        expect.objectContaining({ queryParams: { rules: 'i3' } }),
      );
      expect(commands(`POST ${url}/agenda`)).toEqual([]);

      // "Edit rules" of a match
      clickButton(element.querySelector('app-agenda-list')!, 'Edit rules');
      expect(navigate).toHaveBeenLastCalledWith(
        [],
        expect.objectContaining({ queryParams: { rules: 'i3' }, replaceUrl: false }),
      );
    });

    it('saves a game copy of a match which is no longer on the agenda without a word', async () => {
      await create(runningView());
      list().resized.emit({ id: 'i3', seconds: 1500 });
      await changed();
      child(AddPanel).addMatch.emit(gameDocument({ name: '' }));
      await changed();
      const addedId = list().rows()[4].id;
      list().removed.emit(addedId);
      // Another window removed the match meanwhile
      details().nameChange.emit('Friday cup');
      await bed.push(
        runningView({}, [
          runningView().agenda[0],
          runningView().agenda[1],
          runningView().agenda[3],
        ]),
        fixture,
      );
      bed.api.on(`PUT ${url}/details`, 3);
      await tap('Save');
      expect(commands(`PUT ${url}/details`).length).toBe(1);
      expect(element.querySelector('.banner.error')).toBeNull();
    });

    it('opens no rules for played matches, breaks, or before the view', async () => {
      await create(null, 'i1');
      expect(element.querySelector('app-rules-overlay')).toBeNull();
      bed.hubs.last.connect(runningView());
      await settle(fixture);
      expect(element.querySelector('app-rules-overlay')).toBeNull();
      fixture.componentRef.setInput('rules', 'i4');
      await settle(fixture);
      expect(element.querySelector('app-rules-overlay')).toBeNull();
      fixture.componentRef.setInput('rules', 'nope');
      await settle(fixture);
      expect(element.querySelector('app-rules-overlay')).toBeNull();
      child(AddPanel).addMatch.emit(gameDocument({ id: 'g-quiz', name: 'Quiz' }));
      await changed();
      fixture.componentRef.setInput('rules', list().rows()[4].id);
      await settle(fixture);
      expect(textOf(dialog(), 'h2')).toBe('Rules of Match 3 · Quiz');
      expect(child(RulesOverlay).savedRules()).toEqual(new Set());
    });

    it('keeps the request of a save whose answer is lost, and starts a new one after a refusal', async () => {
      await create(runningView());
      list().removed.emit('i4');
      await changed();
      bed.api.on(`POST ${url}/agenda`, offline());
      await tap('Save');
      expect(textOf(element, '.banner.error')).toContain('No connection');
      await tap('Save');
      const sent = () => commands(`POST ${url}/agenda`).map((call) => call.options!.requestId);
      expect(sent()[1]).toBe(sent()[0]);
      bed.api.on(`POST ${url}/agenda`, refusal('agenda.notFound', 404));
      await tap('Save');
      expect(textOf(element, '.banner.error')).toBeTruthy();
      const answer = later<unknown>();
      bed.api.on(`POST ${url}/agenda`, () => answer.promise);
      await tap('Save');
      expect(sent()[3]).not.toBe(sent()[2]);
      expect(button('Save')!.disabled).toBe(true);
      answer.resolve(5);
      await settle(fixture);
    });

    it('drops the changes of a break which started meanwhile, and says so', async () => {
      const view = runningView();
      await create(view);
      list().resized.emit({ id: 'i4', seconds: 900 });
      list().removed.emit('i3');
      await changed();
      // Match 2 was played and the break started
      await bed.push(
        runningView({}, [
          view.agenda[0],
          { ...view.agenda[1], status: 'done' },
          { ...view.agenda[2], status: 'done', result: matchResult(10, 20) },
          { ...view.agenda[3], status: 'running' },
        ]),
        fixture,
      );
      expect(textOf(element, '.banner.warning')).toContain('A break you changed has started');
      expect(titles()[3]).toBe('Break · 10 min');
      expect(element.querySelector('.dirty')).toBeNull();
      details().nameChange.emit('x');
      await changed();
      expect(element.querySelector('.banner.warning')).toBeNull();
    });

    it('clears the lapsed note with Discard', async () => {
      const view = runningView();
      await create(view);
      list().resized.emit({ id: 'i3', seconds: 1500 });
      list().removed.emit('i4');
      await changed();
      await bed.push(
        runningView({}, [
          view.agenda[0],
          view.agenda[1],
          { ...view.agenda[2], status: 'running' },
          view.agenda[3],
        ]),
        fixture,
      );
      expect(element.querySelector('.banner.warning')).not.toBeNull();
      await tap('Discard');
      expect(element.querySelector('.banner.warning')).toBeNull();
    });

    it('resets PINs after asking', async () => {
      await create(runningView({ teams: [team({ isApproved: true }), blueTeam()] }));
      expect(textsOf(element, '.person-note')).toEqual([
        '1 member · PIN set',
        '1 member · PIN set',
        'PIN set',
      ]);
      bed.api.on(`DELETE ${url}/teams/${blueTeam().id}/pin`, undefined);
      await press('Reset the PIN of Team Blue');
      expect(textOf(dialog(), 'h2')).toBe('Reset the PIN of Team Blue?');
      // A double click: the second click comes before the button is disabled, and is ignored
      clickButton(dialog(), 'Reset PIN');
      await tap('Reset PIN', dialog());
      expect(element.querySelector('[role=dialog]')).toBeNull();
      expect(commands(`DELETE ${url}/teams/${blueTeam().id}/pin`).length).toBe(1);

      bed.api.on(`DELETE ${url}/referee/pin`, offline());
      await press('Reset the PIN of Referee');
      expect(textOf(dialog(), 'h2')).toBe('Reset the PIN of Referee?');
      await tap('Reset PIN', dialog());
      expect(textOf(dialog(), '.dialog-error')).toContain('No connection');
      await tap('Cancel', dialog());
      expect(element.querySelector('[role=dialog]')).toBeNull();
      await press('Reset the PIN of Referee');
      expect(element.querySelector('.dialog-error')).toBeNull();
    });

    it('only shows a finished or archived event', async () => {
      await create(runningView({ finishedAt: '2026-12-06T18:00:00Z' }));
      expect(textOf(element, '.sub')).toBe('Finished · read only');
      expect(element.querySelector('.sub.green')).toBeNull();
      expect(button('Save')).toBeUndefined();
      expect(element.querySelector('app-add-panel, .person button, .handle')).toBeNull();
      expect(details().readonly()).toBe(true);
      expect(textOf(element, '.agenda-note')).toBe(
        'The event is over: its agenda can no longer change.',
      );
      await bed.push(
        runningView({ finishedAt: '2026-12-06T18:00:00Z', archivedAt: '2026-12-07T10:00:00Z' }),
        fixture,
      );
      expect(textOf(element, '.sub')).toBe('Archived · read only');
    });

    it('signs in again when the admin PIN was reset', async () => {
      await create(runningView());
      bed.hubs.last.push('ended', 'session.ended');
      await settle(fixture);
      await tap('Sign in again');
      expect(textOf(dialog(), 'h2')).toBe('Unlock editing');
      await tap('Cancel', dialog());
      expect(element.querySelector('app-unlock-dialog')).toBeNull();
      await tap('Sign in again');
      bed.api.on('POST /api/admin/sign-in', { token: 'new-token' });
      const input = dialog().querySelector<HTMLInputElement>('input')!;
      input.value = '246810';
      input.dispatchEvent(new Event('input'));
      dialog().querySelector('form')!.dispatchEvent(new Event('submit'));
      bed.hubs.autoJoin = [runningView()];
      await settle(fixture);
      expect(element.querySelector('app-unlock-dialog')).toBeNull();
      expect(bed.hubs.last.token).toBe('new-token');
    });

    it('loads the games again after a failure', async () => {
      bed.api.on('GET /api/admin/games', offline());
      await create(runningView());
      expect(textOf(element, 'app-add-panel .banner')).toContain('No connection');
      bed.api.on('GET /api/admin/games', [gameDocument()]);
      await tap('Try again', element.querySelector<HTMLElement>('app-add-panel')!);
      expect(textsOf(element, 'app-add-panel .name')).toEqual(['Platformer race']);
    });

    it('asks before unsaved changes are left', async () => {
      await create(runningView());
      expect(fixture.componentInstance.canLeave()).toBe(true);
      list().removed.emit('i4');
      await changed();
      const leaving = fixture.componentInstance.canLeave() as Promise<boolean>;
      await settle(fixture);
      await tap('Discard and leave');
      expect(await leaving).toBe(true);
    });
  });

  it('is locked without the admin session, and follows the event once unlocked', async () => {
    bed.api.on('GET /api/admin/pin', { isSet: true });
    await create(plannedView());
    expect(textOf(element, '.locked h2')).toBe('Editing is locked');
    expect(bed.hubs.made).toEqual([]);
    expect(element.querySelector('.editor')).toBeNull();
    bed.session.lock();
    await settle(fixture);
    expect(bed.hubs.made).toEqual([]);
  });
});
