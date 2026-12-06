import { TestBed } from '@angular/core/testing';
import { GameDocument, TemplateDocument } from '../../core/api/library';
import { EventSummary } from '../../core/api/models';
import {
  AdminBed,
  eventSummary,
  gameDocument,
  later,
  offline,
  refusal,
  templateDocument,
} from '../../../testing/admin';
import { clickButton, settle, textOf, textsOf } from '../../../testing/team';
import { AdminLibrary, refreshMs } from './admin-library';

describe('AdminLibrary', () => {
  let bed: AdminBed;
  let fixture: ReturnType<typeof TestBed.createComponent<AdminLibrary>>;
  let element: HTMLElement;
  let games: GameDocument[];
  let templates: TemplateDocument[];
  let events: EventSummary[];

  const finished = '2026-12-05T19:00:00Z';

  beforeEach(() => {
    bed = new AdminBed();
    games = [
      gameDocument(),
      gameDocument({ id: 'g-old', name: 'Old game', isActive: false, icon: '🏁' }),
    ];
    templates = [
      templateDocument(),
      templateDocument({ id: 't-old', name: 'Old template', isActive: false }),
    ];
    events = [
      eventSummary(),
      eventSummary({
        id: 'e-done',
        name: 'Last week',
        phase: 'revealed',
        finishedAt: finished,
        winnerRevealedAt: finished,
        photoCount: 1,
      }),
      eventSummary({
        id: 'e-archived',
        name: 'Archived one',
        phase: 'revealed',
        finishedAt: finished,
        winnerRevealedAt: finished,
        archivedAt: finished,
        photoCount: 0,
      }),
      eventSummary({ id: 'e-gone', name: 'Removed one', isActive: false, finishedAt: finished }),
    ];
    bed.api
      .on('GET /api/admin/games', () => games)
      .on('GET /api/admin/templates', () => templates)
      .on('GET /api/admin/events', () => events)
      .on('GET /api/admin/pin', { isSet: true })
      .on('GET /api/admin/session', {});
  });

  afterEach(() => {
    element.remove();
    vi.useRealTimers();
  });

  const create = async () => {
    fixture = TestBed.createComponent(AdminLibrary);
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const tap = async (text: string) => {
    clickButton(element, text);
    await settle(fixture);
  };
  const press = async (label: string) => {
    element.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
    await settle(fixture);
  };
  const column = (index: number) => element.querySelectorAll<HTMLElement>('.column')[index];
  const titles = (index: number) => textsOf(column(index), 'h3');

  describe('read only', () => {
    it('shows the games, templates and events, without the editing controls', async () => {
      await create();
      expect(textOf(element, 'h1')).toBe('Games and events');
      expect(textOf(element, '.lock-state')).toBe('Read only');
      expect(textsOf(element, '.count')).toEqual(['1', '1', '3']);
      expect(titles(0)).toEqual(['Platformer race']);
      expect(textsOf(column(0), '.chip')).toEqual([
        'Hot seat · 60 s',
        'Spies',
        '25 min',
        '2 rules',
      ]);
      expect(titles(1)).toEqual(['Friday team building']);
      expect(textOf(column(1), '.desc')).toBe('2 matches · 1 break · about 1 h');
      expect(textOf(column(1), '.hint')).toBe('Unlock editing to change or start it');
      expect(column(1).querySelectorAll('.strip span').length).toBe(3);
      expect(column(1).querySelectorAll('.strip span.match').length).toBe(2);
      expect(titles(2)).toEqual(['Friday team building', 'Last week', 'Archived one']);
      expect(textsOf(column(2), '.status')).toEqual([
        'Running · Match 2 of 3',
        'Finished',
        'Finished · archived',
      ]);
      expect(textsOf(column(2), '.score-note')).toEqual([
        'so far',
        'Team Orange won',
        'Team Orange won',
      ]);
      expect(textsOf(column(2), '.btn')).toEqual([
        'Open scoreboard',
        'Open results',
        'Open results',
      ]);
      expect(
        element.querySelector('a[href="/admin/games/new"], .side-actions, .event .btn.danger'),
      ).toBeNull();
      // The events are read without a session
      expect(bed.api.sent('GET /api/admin/events')[0].options).toEqual({ token: null });
    });

    it('asks for the first admin PIN on the first visit', async () => {
      bed.api.on('GET /api/admin/pin', { isSet: false });
      await create();
      expect(textOf(element, '[role=dialog] h2')).toBe('Set the admin PIN');
      await tap('Later');
      expect(element.querySelector('[role=dialog]')).toBeNull();
    });

    it('unlocks editing', async () => {
      await create();
      await tap('Unlock editing');
      expect(textOf(element, '[role=dialog] h2')).toBe('Unlock editing');
      bed.api.on('POST /api/admin/sign-in', { token: 'admin-token' });
      const input = element.querySelector<HTMLInputElement>('[role=dialog] input')!;
      input.value = '246810';
      input.dispatchEvent(new Event('input'));
      element.querySelector('form')!.dispatchEvent(new Event('submit'));
      await settle(fixture);
      expect(element.querySelector('[role=dialog]')).toBeNull();
      expect(textOf(element, '.lock-state')).toBe('Editing unlocked');
      expect(bed.api.sent('GET /api/admin/events').at(-1)!.options).toEqual({
        token: 'admin-token',
      });
    });

    it('says when the session ended', async () => {
      bed.unlock();
      bed.api.on('GET /api/admin/session', refusal('session.ended', 401));
      await create();
      expect(textOf(element, '.banner.warning')).toContain('The admin PIN was reset');
      expect(textOf(element, '.lock-state')).toBe('Read only');
    });

    it('loads again after a failure, and keeps what it shows when a refresh fails', async () => {
      bed.api.on('GET /api/admin/events', offline());
      await create();
      expect(textOf(element, '.banner.load span')).toContain('No connection');
      bed.api.on('GET /api/admin/events', () => events);
      await tap('Try again');
      expect(titles(2).length).toBe(3);
      bed.api.on('GET /api/admin/games', offline());
      window.dispatchEvent(new Event('focus'));
      await settle(fixture);
      expect(titles(0)).toEqual(['Platformer race']);
      expect(element.querySelector('.banner')).toBeNull();
    });

    it('waits for the first load before refreshing', async () => {
      const first = later<unknown>();
      bed.api.on('GET /api/admin/events', () => first.promise);
      await create();
      expect(textOf(element, '.loading')).toBe('Loading…');
      window.dispatchEvent(new Event('focus'));
      await settle(fixture);
      expect(bed.api.sent('GET /api/admin/games').length).toBe(1);
      first.resolve(events);
      await settle(fixture);
      expect(titles(2).length).toBe(3);
    });

    it('refreshes every few seconds while it is open', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      await create();
      events = [eventSummary({ name: 'Renamed' })];
      vi.advanceTimersByTime(refreshMs);
      await settle(fixture);
      expect(titles(2)).toEqual(['Renamed']);
      fixture.destroy();
      vi.advanceTimersByTime(refreshMs);
      expect(bed.api.sent('GET /api/admin/events').length).toBe(2);
    });

    it('says what to do in empty columns', async () => {
      games = [];
      templates = [];
      events = [];
      await create();
      expect(textsOf(element, '.list > .note')).toEqual([
        'No games yet. Unlock editing to add the games of the event.',
        'No event templates yet. A template is the agenda of an event: matches and breaks.',
        'Removing a template does not affect events started from it.',
        'No events yet. Start one from an event template.',
        expect.stringContaining('Starting a template makes a copy of it'),
      ]);
    });
  });

  describe('unlocked', () => {
    beforeEach(() => bed.unlock());

    it('links to the editors', async () => {
      await create();
      const links = [...element.querySelectorAll('a.btn')].map((a) => a.getAttribute('href'));
      expect(links).toEqual(
        expect.arrayContaining([
          '/admin/games/new',
          '/admin/games/g-platformer',
          '/admin/templates/new',
          '/admin/templates/t-friday',
          '/admin/events/e-friday',
          '/screen/e-friday',
        ]),
      );
      expect(textOf(column(2), '.hint')).toBe('Finish it before removing');
    });

    it('asks for the games of the event in an empty column', async () => {
      games = [];
      await create();
      expect(textOf(column(0), '.list > .note')).toBe('No games yet. Add the games of the event.');
    });

    it('drops the answer of a read which an action overtook', async () => {
      await create();
      // A refresh (the focus) is slow; meanwhile the event is removed and read again
      const slow = later<unknown>();
      bed.api.on('GET /api/admin/events', () => slow.promise);
      window.dispatchEvent(new Event('focus'));
      await settle(fixture);
      const before = [...events];
      events = events.map((event) =>
        event.id === 'e-done' ? { ...event, isActive: false } : event,
      );
      bed.api.on('GET /api/admin/events', () => events);
      bed.api.on('DELETE /api/admin/events/e-done', undefined);
      await press('Remove Last week');
      expect(titles(2)).toEqual(['Friday team building', 'Archived one']);
      slow.resolve(before);
      await settle(fixture);
      expect(titles(2)).toEqual(['Friday team building', 'Archived one']);
    });

    it('locks editing', async () => {
      await create();
      await tap('Lock');
      expect(textOf(element, '.lock-state')).toBe('Read only');
    });

    it('removes and restores games, templates and events', async () => {
      bed.api
        .on('DELETE /api/admin/games/g-platformer', undefined)
        .on('POST /api/admin/games/g-old/restore', undefined)
        .on('DELETE /api/admin/templates/t-friday', undefined)
        .on('POST /api/admin/templates/t-old/restore', undefined)
        .on('DELETE /api/admin/events/e-done', undefined)
        .on('POST /api/admin/events/e-gone/restore', undefined);
      await create();
      await press('Remove Platformer race');
      await tap('Show removed games (1)');
      expect(titles(0)).toEqual(['Platformer race', 'Old game']);
      expect(textOf(column(0), '.removed .desc')).toContain('Removed ·');
      await press('Restore Old game');
      await tap('Hide removed games');
      await press('Remove Friday team building');
      await tap('Show removed templates (1)');
      await press('Restore Old template');
      await tap('Hide removed templates');
      await press('Remove Last week');
      await tap('Show removed events (1)');
      expect(textsOf(column(2), '.removed .status')).toEqual(['Removed']);
      await press('Restore Removed one');
      await tap('Hide removed events');
      expect(
        bed.api.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`),
      ).toEqual([
        'DELETE /api/admin/games/g-platformer',
        'POST /api/admin/games/g-old/restore',
        'DELETE /api/admin/templates/t-friday',
        'POST /api/admin/templates/t-old/restore',
        'DELETE /api/admin/events/e-done',
        'POST /api/admin/events/e-gone/restore',
      ]);
    });

    it('runs one action at a time, and says why one failed', async () => {
      const removing = later<unknown>();
      bed.api.on('DELETE /api/admin/games/g-platformer', () => removing.promise);
      bed.api.on('DELETE /api/admin/templates/t-friday', undefined);
      await create();
      await press('Remove Platformer race');
      expect(
        element.querySelector<HTMLButtonElement>('[aria-label="Remove Platformer race"]')!.disabled,
      ).toBe(true);
      await press('Remove Friday team building');
      expect(bed.api.sent('DELETE /api/admin/templates/t-friday')).toEqual([]);
      removing.resolve(refusal('game.notFound', 404));
      await settle(fixture);
      expect(textOf(element, '.banner.error span')).toBe(
        'This game was removed from the library. Pick another one.',
      );
      await tap('OK');
      expect(element.querySelector('.banner.error')).toBeNull();
    });

    it('starts an event from a template', async () => {
      bed.api.on('POST /api/admin/templates/t-friday/start', undefined);
      await create();
      await tap('Start event');
      expect(textOf(element, '[role=dialog] h2')).toBe('Start “Friday team building”?');
      expect(textOf(element, '.dialog-box.warning')).toContain('Friday team building');
      clickButton(element.querySelector('[role=dialog]')!, 'Start event');
      await settle(fixture);
      expect(element.querySelector('[role=dialog]')).toBeNull();
      const [start] = bed.api.sent('POST /api/admin/templates/t-friday/start');
      const id = (start.body as { eventId: string }).eventId;
      expect(element.querySelector('.banner.success a')!.getAttribute('href')).toBe(
        `/screen/${id}`,
      );
      await tap('Close');
      expect(element.querySelector('.banner.success')).toBeNull();
      await tap('Start event');
      await tap('Cancel');
      expect(element.querySelector('[role=dialog]')).toBeNull();
    });

    it('archives a finished event after asking', async () => {
      bed.api.on('POST /api/admin/events/e-done/archive', refusal('event.running'));
      await create();
      expect(element.querySelector('[aria-label="Archive Archived one"]')).toBeNull();
      await press('Archive Last week');
      expect(textOf(element, '[role=dialog] h2')).toBe('Archive “Last week”?');
      expect(textOf(element, '.dialog-text')).toContain('(1 photo)');
      await tap('Archive and delete photos');
      expect(textOf(element, '.dialog-error')).toBe('The event is running: finish it first.');
      expect(element.querySelector('.banner.error')).toBeNull();
      await tap('Cancel');
      expect(element.querySelector('.banner.error')).toBeNull();
      bed.api.on('POST /api/admin/events/e-done/archive', undefined);
      await press('Archive Last week');
      await tap('Archive and delete photos');
      expect(element.querySelector('[role=dialog]')).toBeNull();
      expect(bed.api.sent('POST /api/admin/events/e-done/archive').length).toBe(2);
    });

    it('says when an event has no photos to delete', async () => {
      events = [eventSummary({ id: 'e-x', name: 'Quiet', finishedAt: finished, photoCount: 0 })];
      await create();
      await press('Archive Quiet');
      expect(textOf(element, '.dialog-text')).toBe(
        'This event has no member photos to delete. Scores, results and member names are kept, and the event can still be opened.',
      );
      expect(element.querySelector('.dialog-box')).toBeNull();
      bed.api.on('POST /api/admin/events/e-x/archive', undefined);
      clickButton(element.querySelector<HTMLElement>('[role=dialog]')!, 'Archive');
      await settle(fixture);
      expect(bed.api.sent('POST /api/admin/events/e-x/archive').length).toBe(1);
    });
  });
});
