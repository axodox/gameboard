import { TestBed } from '@angular/core/testing';
import {
  AdminBed,
  eventSummary,
  later,
  offline,
  refusal,
  templateDocument,
} from '../../../testing/admin';
import { settle, textOf } from '../../../testing/team';
import { StartDialog, StartedBanner, StartedEvent } from './start-dialog';

describe('StartDialog', () => {
  let bed: AdminBed;
  let fixture: ReturnType<typeof TestBed.createComponent<StartDialog>>;
  let element: HTMLElement;
  let started: StartedEvent[];
  let closed: number;
  const startUrl = 'POST /api/admin/templates/t-friday/start';

  beforeEach(() => {
    bed = new AdminBed();
    bed.unlock();
  });

  afterEach(() => element.remove());

  const create = async (saveFirst: (() => Promise<void>) | null = null) => {
    fixture = TestBed.createComponent(StartDialog);
    fixture.componentRef.setInput('template', templateDocument());
    fixture.componentRef.setInput('saveFirst', saveFirst);
    started = [];
    closed = 0;
    fixture.componentInstance.started.subscribe((event) => started.push(event));
    fixture.componentInstance.closed.subscribe(() => closed++);
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const click = async (text: string) => {
    [...element.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent!.trim() === text)!
      .click();
    await settle(fixture);
  };

  it('starts an event with an id of its own, once, also when sent again', async () => {
    bed.api.on('GET /api/admin/events', [eventSummary({ finishedAt: '2026-12-05T20:00:00Z' })]);
    bed.api.on(startUrl, offline());
    await create();
    expect(textOf(element, 'h2')).toBe('Start “Friday team building”?');
    expect(textOf(element, '.dialog-text')).not.toContain('saved first');
    expect(element.querySelector('.dialog-box')).toBeNull();
    await click('Start event');
    expect(textOf(element, '.dialog-error')).toContain('No connection to the Gameboard server');
    bed.api.on(startUrl, undefined);
    await click('Start event');
    const [first, second] = bed.api.sent(startUrl);
    expect(second.body).toEqual(first.body);
    expect((first.body as { eventId: string }).eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.options!.token).toBe('admin-token');
    expect(started).toEqual([
      { id: (first.body as { eventId: string }).eventId, name: 'Friday team building' },
    ]);
  });

  it('warns when another event runs, and is busy while starting', async () => {
    bed.api.on('GET /api/admin/events', [
      eventSummary({ name: 'Old', isActive: false }),
      eventSummary({ name: 'Monday games' }),
    ]);
    const answer = later<unknown>();
    bed.api.on(startUrl, () => answer.promise);
    await create();
    expect(textOf(element, '.dialog-box.warning')).toContain('Monday games');
    // A double click: the second one comes before the button is disabled, and is ignored
    const start = [...element.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent!.trim() === 'Start event',
    )!;
    start.click();
    await click('Start event');
    expect(bed.api.sent(startUrl).length).toBe(1);
    expect(
      [...element.querySelectorAll<HTMLButtonElement>('[actions]')].every((b) => b.disabled),
    ).toBe(true);
    answer.resolve(undefined);
    await settle(fixture);
    expect(started.length).toBe(1);
  });

  it('saves the changes first, and does not start when saving fails', async () => {
    bed.api.on('GET /api/admin/events', offline());
    bed.api.on(startUrl, undefined);
    const save = vi
      .fn()
      .mockRejectedValueOnce(refusal('template.noMatch'))
      .mockResolvedValue(undefined);
    await create(save);
    expect(textOf(element, '.dialog-text')).toContain('Unsaved changes are saved first.');
    await click('Start event');
    expect(textOf(element, '.dialog-error')).toBe('The agenda needs at least one match.');
    expect(bed.api.sent(startUrl)).toEqual([]);
    await click('Start event');
    expect(save).toHaveBeenCalledTimes(2);
    expect(started.length).toBe(1);
  });

  it('closes with Cancel and Escape', async () => {
    bed.api.on('GET /api/admin/events', []);
    await create();
    await click('Cancel');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toBe(2);
  });
});

describe('StartedBanner', () => {
  it('links to the welcome screen of the new event', async () => {
    new AdminBed();
    const fixture = TestBed.createComponent(StartedBanner);
    fixture.componentRef.setInput('event', { id: 'e1', name: 'Friday' });
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    await settle(fixture);
    const element = fixture.nativeElement as HTMLElement;
    expect(textOf(element, 'span')).toBe(
      '“Friday” was created · open its welcome page on the big screen',
    );
    expect(element.querySelector('a')!.getAttribute('href')).toBe('/screen/e1');
    element.querySelector('button')!.click();
    expect(closed).toBe(1);
  });
});
