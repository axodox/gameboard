import { CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { MockInstance } from 'vitest';
import { LibraryGame } from '../../core/api/library';
import { AgendaItemView, EventView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import {
  agendaBreak,
  agendaMatch,
  matchResult,
  RefereeBed,
  refereeView,
} from '../../../testing/referee';
import { clickButton, settle, textOf, textsOf } from '../../../testing/team';
import { eventId, eventView } from '../../../testing/views';
import { AgendaDraft } from '../../shared/agenda-draft';
import { RefereeAgenda } from './referee-agenda';

describe('RefereeAgenda', () => {
  let bed: RefereeBed;
  let fixture: ReturnType<typeof TestBed.createComponent<RefereeAgenda>>;
  let element: HTMLElement;
  let navigate: MockInstance;
  let i18n: I18n;
  const draftKey = `gameboard.referee.agenda.${eventId}`;
  const time = (at: string) => i18n.timeOfDay(at);

  /** Played matches of every kind, the match waiting for certification, then a break, a match and a break. */
  const agenda: AgendaItemView[] = [
    agendaMatch('a1', 1, 'done', { result: matchResult(100, 50), start: '2026-12-06T15:00:00Z' }),
    agendaBreak('a2', 'done', { start: '2026-12-06T15:20:00Z' }),
    agendaMatch('a3', 2, 'abandoned', {
      result: matchResult(0, 0, { isAbandoned: true, winners: [] }),
      start: '2026-12-06T15:30:00Z',
    }),
    agendaMatch('a4', 3, 'excluded', {
      result: matchResult(10, 20),
      start: '2026-12-06T15:50:00Z',
    }),
    agendaMatch('a5', 4, 'done', { result: matchResult(30, 30), start: '2026-12-06T16:10:00Z' }),
    agendaMatch('e6', 5, 'ended', { start: '2026-12-06T16:30:00Z' }),
    agendaBreak('b1', 'next', { start: '2026-12-06T17:10:00Z' }),
    agendaMatch('m7', 6, 'upcoming'),
    agendaBreak('b2', 'upcoming', { breakSeconds: 300 }),
  ];
  const view = (overrides: Partial<EventView> = {}) =>
    refereeView({ phase: 'matchEnded', agenda, ...overrides });

  beforeEach(() => {
    bed = new RefereeBed();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    i18n = TestBed.inject(I18n);
  });

  afterEach(() => bed.http.verify());

  const create = async (shown?: EventView) => {
    if (shown) await bed.open(shown);
    fixture = TestBed.createComponent(RefereeAgenda);
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const press = async (label: string) => {
    element.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
    await settle(fixture);
  };
  const tap = async (text: string) => {
    clickButton(element, text);
    await settle(fixture);
  };
  const upcoming = () => textsOf(element, '.upcoming .title');
  const draft = () => JSON.parse(localStorage.getItem(draftKey)!) as AgendaDraft;
  const slide = async () => {
    element
      .querySelector<HTMLElement>('app-slide-to-confirm [role=slider]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
    await settle(fixture);
  };
  /** Picks the choice of the open sheet whose title is `title`. */
  const choose = async (title: string) => {
    const choice = [...element.querySelectorAll<HTMLButtonElement>('[role=dialog] .choice')].find(
      (c) => textOf(c, '.choice-title') === title,
    );
    if (!choice) throw new Error(`No choice "${title}"`);
    choice.click();
    await settle(fixture);
  };
  const choices = () => textsOf(element, '[role=dialog] .choice-title');

  it('waits for the referee view', async () => {
    await create(eventView({ isRefereePinSet: true }));
    expect(textOf(element, '.loading')).toBe('Loading…');
    expect(element.querySelector('.ends, .done, .unsaved')).toBeNull();
  });

  describe('signed in', () => {
    beforeEach(() => bed.signIn());

    it('shows the played items in place and the upcoming ones timed from the next', async () => {
      await create(view());
      expect(textOf(element, '.sub')).toBe('Friday team building · Referee');
      expect(textOf(element, 'h1')).toBe('Edit agenda');
      expect(textOf(element, '.ends')).toBe(`Ends ~${time('2026-12-06T17:45:00Z')}`);
      expect(textsOf(element, '.fixed .time')).toEqual(
        agenda.slice(0, 6).map((item) => time(item.start)),
      );
      expect(textsOf(element, '.fixed .title')).toEqual([
        'Match 1 · Quick race',
        'Break · 10 min',
        'Match 2 · Quick race',
        'Match 3 · Quick race',
        'Match 4 · Quick race',
        'Match 5 · Quick race',
      ]);
      expect(textsOf(element, '.fixed .item-sub')).toEqual([
        'Team Orange won · 100 : 50',
        'Done',
        'Abandoned',
        'Excluded from results · 10 : 20',
        'Draw · 30 : 30',
        'Not certified',
      ]);
      expect(element.querySelectorAll('.fixed.past').length).toBe(5);
      expect(element.querySelector('.fixed.now .now-pill')).not.toBeNull();
      expect(element.querySelectorAll('.title.excluded').length).toBe(1);
      expect(element.querySelectorAll('.options').length).toBe(4);

      expect(textsOf(element, '.upcoming .time')).toEqual(
        ['2026-12-06T17:10:00Z', '2026-12-06T17:20:00Z', '2026-12-06T17:40:00Z'].map(time),
      );
      expect(upcoming()).toEqual(['Break · 10 min', 'Match 6 · Quick race', 'Break · 5 min']);
      expect(textsOf(element, '.upcoming .item-sub')).toEqual([
        'Hot seat · spies · 60 s rounds · 20 min',
      ]);
      const shorter = element.querySelectorAll<HTMLButtonElement>('[aria-label="Shorter break"]');
      expect([...shorter].map((b) => b.disabled)).toEqual([false, true]);
      expect(element.querySelector('.saved, .unsaved')).toBeNull();
      await tap('Done');
      expect(navigate).toHaveBeenCalledWith(['/referee', eventId]);
      await press('Back to referee controls');
      expect(navigate).toHaveBeenCalledTimes(2);
    });

    it('times the upcoming items from the estimated end, or from now', async () => {
      const done = [agenda[0], agendaBreak('b0', 'running', { start: '2026-12-06T16:55:00Z' })];
      await create(view({ phase: 'break', agenda: done, estimatedEnd: '2026-12-06T17:05:00Z' }));
      expect(textsOf(element, '.fixed .item-sub')).toEqual([
        'Team Orange won · 100 : 50',
        'Running',
      ]);
      expect(element.querySelector('.fixed.now')).not.toBeNull();
      await tap('+ Add break');
      expect(textsOf(element, '.upcoming .time')).toEqual([time('2026-12-06T17:05:00Z')]);
      await bed.push(
        view({ phase: 'break', agenda: done, estimatedEnd: '2026-12-06T16:50:00Z' }),
        fixture,
      );
      expect(textsOf(element, '.upcoming .time')).toEqual([time('2026-12-06T17:00:00Z')]);
      expect(textOf(element, '.upcoming .item-sub')).toBeUndefined();
    });

    it('edits the upcoming items, kept on the phone, and saves them with the slide', async () => {
      const warn = vi.spyOn(console, 'warn');
      await create(view());
      await press('Longer break');
      expect(upcoming()[0]).toBe('Break · 15 min');
      expect(textOf(element, '.unsaved-text')).toBe('Unsaved changes');
      expect(element.querySelector('.done, .totals')).toBeNull();
      await press('Remove Break · 5 min');
      await tap('+ Add break');
      expect(upcoming()).toEqual(['Break · 15 min', 'Match 6 · Quick race', 'Break · 10 min']);

      // The arrow keys move an item, and the focus stays on it
      const handle = (index: number) =>
        element.querySelectorAll<HTMLButtonElement>('.handle')[index];
      handle(0).focus();
      handle(0).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
      await settle(fixture);
      expect(upcoming()).toEqual(['Match 6 · Quick race', 'Break · 15 min', 'Break · 10 min']);
      expect(document.activeElement).toBe(handle(1));
      for (const [index, key] of [
        [0, 'ArrowUp'],
        [2, 'ArrowDown'],
        [1, 'Enter'],
      ] as const) {
        const event = new KeyboardEvent('keydown', { key, cancelable: true });
        handle(index).dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
      }
      await settle(fixture);
      handle(2).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true }));
      await settle(fixture);
      expect(upcoming()).toEqual(['Match 6 · Quick race', 'Break · 10 min', 'Break · 15 min']);

      // A drag moves it too
      const list = fixture.debugElement.query(By.directive(CdkDropList)).injector.get(CdkDropList);
      list.dropped.emit({ previousIndex: 2, currentIndex: 0 } as CdkDragDrop<unknown>);
      await settle(fixture);
      expect(upcoming()).toEqual(['Break · 15 min', 'Match 6 · Quick race', 'Break · 10 min']);
      expect(textsOf(element, '.upcoming .time')).toEqual(
        ['2026-12-06T17:10:00Z', '2026-12-06T17:25:00Z', '2026-12-06T17:45:00Z'].map(time),
      );

      // A reload keeps the draft
      fixture.destroy();
      await create();
      expect(upcoming()).toEqual(['Break · 15 min', 'Match 6 · Quick race', 'Break · 10 min']);
      const added = draft().added[0].id;

      await slide();
      const saved = view({
        agenda: [
          ...agenda.slice(0, 6),
          { ...agenda[6], breakSeconds: 900 },
          agenda[7],
          agendaBreak(added, 'upcoming'),
        ],
      });
      const request = await bed.run('POST', '/agenda', saved, fixture);
      expect(request.request.body).toEqual({
        changes: [
          { op: 'remove', itemId: 'b2' },
          { op: 'addBreak', itemId: added, seconds: 600 },
          { op: 'breakDuration', itemId: 'b1', seconds: 900 },
        ],
      });
      expect(localStorage.getItem(draftKey)).toBeNull();
      expect(textOf(element, '.saved')).toBe('Agenda saved · the big screen is updated');
      // The slider was gone with the changes: it is not reset after it was destroyed (NG0953)
      expect(warn).not.toHaveBeenCalled();
      await tap('+ Add break');
      expect(element.querySelector('.saved')).toBeNull();
    });

    it('keeps the changes made while the draft is being saved', async () => {
      await create(view());
      await press('Remove Match 6 · Quick race');
      await slide();
      await tap('+ Add break');
      const saved = view({ agenda: [...agenda.slice(0, 7), agenda[8]] });
      const request = await bed.run('POST', '/agenda', saved, fixture);
      expect(request.request.body).toEqual({ changes: [{ op: 'remove', itemId: 'm7' }] });
      expect(upcoming()).toEqual(['Break · 10 min', 'Break · 5 min', 'Break · 10 min']);
      expect(element.querySelector('.saved')).toBeNull();
      expect(element.querySelector('.unsaved')).not.toBeNull();
      expect(
        element.querySelector('app-slide-to-confirm [role=slider]')!.getAttribute('aria-valuenow'),
      ).toBe('0');
      expect(draft().added.length).toBe(1);
    });

    it('drops the new length of a break which started meanwhile, and says so', async () => {
      await create(view());
      await press('Longer break');
      await tap('+ Add break');
      expect(element.querySelector('.lapsed')).toBeNull();
      const running = agenda.map((item) =>
        item.id === 'b1' ? { ...item, status: 'running' as const } : item,
      );
      await bed.push(view({ phase: 'break', agenda: running }), fixture);
      expect(textsOf(element, '.fixed .title').at(-1)).toBe('Break · 10 min');
      expect(textOf(element, '.lapsed')).toContain('its new length was dropped');
      expect(draft().durations).toEqual({});
      expect(draft().added.length).toBe(1);
      await tap('+ Add break');
      expect(element.querySelector('.lapsed')).toBeNull();

      // Or until the draft is discarded
      localStorage.setItem(draftKey, JSON.stringify({ ...draft(), durations: { b1: 900 } }));
      fixture.destroy();
      await create();
      expect(element.querySelector('.lapsed')).not.toBeNull();
      await tap('Discard');
      expect(element.querySelector('.lapsed')).toBeNull();
    });

    it('says why saving failed, and discards the draft', async () => {
      await create(view());
      await press('Remove Match 6 · Quick race');
      await slide();
      await bed.refuse('POST', '/agenda', 'agenda.started', fixture);
      expect(textOf(element, '.unsaved .error')).not.toBeUndefined();
      expect(
        element.querySelector('app-slide-to-confirm [role=slider]')!.getAttribute('aria-valuenow'),
      ).toBe('0');
      await tap('Discard');
      expect(upcoming()).toEqual(['Break · 10 min', 'Match 6 · Quick race', 'Break · 5 min']);
      expect(element.querySelector('.unsaved')).toBeNull();
      expect(localStorage.getItem(draftKey)).toBeNull();
    });

    it('keeps breaks between 5 minutes and 4 hours', async () => {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          order: null,
          removed: [],
          durations: { b1: 14_100 },
          added: [],
          included: {},
        }),
      );
      await create(view());
      expect(upcoming()[0]).toBe('Break · 235 min');
      await press('Longer break');
      expect(upcoming()[0]).toBe('Break · 240 min');
      expect(
        element.querySelector<HTMLButtonElement>('[aria-label="Longer break"]')!.disabled,
      ).toBe(true);
    });

    it('excludes a played match from the results and restores one, with the totals', async () => {
      await create(view());
      await press('Options for Match 1 · Quick race');
      expect(element.querySelector('[role=dialog]')!.getAttribute('aria-label')).toBe(
        'Match 1 · Quick race',
      );
      expect(textOf(element, '[role=dialog] .sheet-text')).toBe('Team Orange won · 100 : 50');
      expect(choices()).toEqual(['Replay match', 'Exclude from results']);
      await choose('Exclude from results');
      expect(element.querySelector('[role=dialog]')).toBeNull();
      expect(textsOf(element, '.total')).toEqual(['Team Orange 130 → 30', 'Team Blue 80 → 30']);

      await press('Options for Match 3 · Quick race');
      expect(choices()).toEqual(['Replay match', 'Restore to results']);
      await choose('Restore to results');
      expect(textsOf(element, '.total')).toEqual(['Team Orange 130 → 40', 'Team Blue 80 → 50']);
      await press('Options for Match 1 · Quick race');
      await choose('Restore to results');
      expect(textsOf(element, '.total')).toEqual(['Team Orange 130 → 140', 'Team Blue 80 → 100']);
      await press('Options for Match 3 · Quick race');
      await choose('Exclude from results');
      expect(element.querySelector('.totals, .unsaved')).toBeNull();
    });

    it('replays a played match once, first of the upcoming items', async () => {
      await create(view());
      await press('Options for Match 2 · Quick race');
      // An abandoned match counts for nobody anyway
      expect(choices()).toEqual(['Replay match']);
      await choose('Replay match');
      expect(upcoming()).toEqual([
        'Match 6 · Quick race (replay)',
        'Break · 10 min',
        'Match 7 · Quick race',
        'Break · 5 min',
      ]);
      await press('Options for Match 2 · Quick race');
      expect(choices()).toEqual([]);
      await tap('Cancel');
      expect(element.querySelector('[role=dialog]')).toBeNull();

      // After a move the replay still goes first; the replayed match stops counting
      await press('Options for Match 1 · Quick race');
      await choose('Exclude from results');
      const handle = element.querySelectorAll<HTMLButtonElement>('.handle')[1];
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true }));
      await settle(fixture);
      await press('Options for Match 1 · Quick race');
      await choose('Replay match');
      expect(upcoming()[0]).toBe('Match 6 · Quick race (replay)');
      expect(upcoming()[2]).toBe('Match 7 · Quick race (replay)');
      expect(draft().included).toEqual({});
      expect(textsOf(element, '.fixed .item-sub')[0]).toBe('Excluded from results · 100 : 50');
      await press('Remove Match 6 · Quick race (replay)');
      expect(upcoming()[0]).toBe('Break · 10 min');
    });

    it('closes a sheet with Escape or a tap outside', async () => {
      await create(view());
      await press('Options for Match 4 · Quick race');
      expect(textOf(element, '[role=dialog] .sheet-text')).toBe('Draw · 30 : 30');
      expect(document.activeElement!.textContent).toContain('Replay match');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await settle(fixture);
      expect(element.querySelector('[role=dialog]')).toBeNull();
      await press('Options for Match 4 · Quick race');
      element.querySelector<HTMLElement>('.backdrop')!.click();
      await settle(fixture);
      expect(element.querySelector('[role=dialog]')).toBeNull();
    });

    it('adds a match of the library, and tries again when the games did not load', async () => {
      await create(view());
      await tap('+ Add match');
      expect(element.querySelector('[role=dialog]')!.getAttribute('aria-label')).toBe('Add match');
      expect(textsOf(element, '[role=dialog] .sheet-text')[1]).toBe('Loading the games…');
      bed.http
        .expectOne('/api/admin/games')
        .flush(null, { status: 500, statusText: 'Server Error' });
      await settle(fixture);
      expect(textOf(element, '[role=dialog] .error')).toBe(
        'Something went wrong (500). Try again.',
      );

      await tap('Try again');
      const game = (overrides: Partial<LibraryGame>): LibraryGame => ({
        id: 'g2',
        isActive: true,
        name: 'Tower',
        description: '',
        icon: '🗼',
        matchLength: '00:15:00',
        hotSeatInterval: '00:00:00',
        spySwapInterval: '00:00:00',
        ...overrides,
      });
      bed.http
        .expectOne('/api/admin/games')
        .flush([game({}), game({ id: 'g3', name: 'Old', isActive: false })]);
      await settle(fixture);
      expect(element.querySelector('[role=dialog] .error')).toBeNull();
      expect(textsOf(element, '.choice-title')).toEqual(['Tower']);
      expect(textOf(element, '.choice-length')).toBe('15 min');
      await choose('Tower');
      expect(element.querySelector('[role=dialog]')).toBeNull();
      expect(upcoming()).toEqual([
        'Break · 10 min',
        'Match 6 · Quick race',
        'Break · 5 min',
        'Match 7 · Tower',
      ]);
      expect(draft().added).toEqual([
        {
          kind: 'match',
          id: expect.any(String),
          game: expect.objectContaining({ id: 'g2', matchSeconds: 900 }),
        },
      ]);

      await tap('+ Add match');
      bed.http.expectOne('/api/admin/games').flush([]);
      await settle(fixture);
      expect(textsOf(element, '[role=dialog] .sheet-text')[1]).toContain(
        'The library has no games.',
      );
      await tap('Cancel');
      expect(element.querySelector('[role=dialog]')).toBeNull();
    });

    it('leaves once the event is finished or archived', async () => {
      await create(view());
      expect(navigate).not.toHaveBeenCalled();
      await bed.push(view({ phase: 'finished', finishedAt: '2026-12-06T17:00:00Z' }), fixture);
      expect(navigate).toHaveBeenCalledWith(['/referee', eventId]);
      await bed.push(view({ archivedAt: '2026-12-06T17:00:00Z' }), fixture);
      expect(navigate).toHaveBeenCalledTimes(2);
    });
  });
});
