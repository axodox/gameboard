import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { RouterTestingHarness } from '@angular/router/testing';
import { MockInstance } from 'vitest';
import { GameDocument, TemplateDocument } from '../../core/api/library';
import {
  AdminBed,
  gameDocument,
  later,
  offline,
  refusal,
  templateDocument,
} from '../../../testing/admin';
import { clickButton, settle, textOf, textsOf } from '../../../testing/team';
import { adminRoutes } from '../admin.routes';
import { AgendaList } from '../agenda/agenda-list';
import { EventDetails } from '../agenda/event-details';
import { RulesOverlay } from '../agenda/rules-overlay';
import {
  defaultStartTime,
  newTemplate,
  newTemplateId,
  TemplatePage,
  templateProblem,
} from './template-page';

describe('templateProblem', () => {
  const match = (game: GameDocument) => ({ id: 'ti9', game, breakDuration: null });

  it('needs a name and a match, and games the server takes', () => {
    expect(newTemplateId).toBe('new');
    expect(newTemplate()).toMatchObject({
      name: '',
      plannedStartTime: defaultStartTime,
      agenda: [],
    });
    expect(templateProblem(templateDocument({ name: '' }))).toEqual({
      key: 'errors.template.nameRequired',
    });
    expect(
      templateProblem(
        templateDocument({ agenda: [{ id: 'b', game: null, breakDuration: '00:05:00' }] }),
      ),
    ).toEqual({ key: 'errors.template.noMatch' });
    expect(
      templateProblem(
        templateDocument({ agenda: [match(gameDocument()), match(gameDocument({ name: '' }))] }),
      ),
    ).toEqual({ key: 'errors.game.nameRequired', itemId: 'ti9' });
    expect(templateProblem(templateDocument())).toBeNull();
  });
});

describe('TemplatePage', () => {
  let bed: AdminBed;
  let fixture: ReturnType<typeof TestBed.createComponent<TemplatePage>>;
  let element: HTMLElement;
  let navigate: MockInstance;
  const templateUrl = '/api/admin/templates/t-friday';

  beforeEach(() => {
    bed = new AdminBed();
    navigate = vi.spyOn(bed.router, 'navigate').mockResolvedValue(true);
    bed.api.on('GET /api/admin/games', [
      gameDocument(),
      gameDocument({ id: 'g-quiz', name: 'Quiz' }),
    ]);
    bed.api.on('GET /api/admin/events', []);
  });

  afterEach(() => element.remove());

  const create = async (id: string, rules?: string) => {
    fixture = TestBed.createComponent(TemplatePage);
    fixture.componentRef.setInput('template', id);
    if (rules) fixture.componentRef.setInput('rules', rules);
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const loadSample = async (rules?: string) => {
    bed.api.on(`GET ${templateUrl}`, templateDocument());
    await create('t-friday', rules);
  };
  const tap = async (text: string) => {
    clickButton(element, text);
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
  const changed = async () => settle(fixture);
  const draft = () =>
    (fixture.componentInstance as unknown as { draft: () => TemplateDocument }).draft();
  const titles = () => textsOf(element, 'app-agenda-list .title');
  const button = (text: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent!.trim() === text,
    );
  const puts = (id = 't-friday') => bed.api.sent(`PUT /api/admin/templates/${id}`);

  describe('unlocked', () => {
    beforeEach(() => bed.unlock());

    it('creates a template, which gets its own address once saved', async () => {
      await create(newTemplateId);
      expect(textOf(element, 'h1')).toBe('New event template');
      expect(textOf(element, '.sub')).toBe('New event template · not saved yet');
      expect(textOf(element, '.agenda-note')).toBe(
        'The agenda is empty. Add matches and breaks from the right.',
      );
      expect(element.querySelector('.agenda-summary')).toBeNull();
      expect(button('Save')!.disabled).toBe(true);

      await press('Add a 10 minute break');
      expect(titles()).toEqual(['Break']);
      await tap('Save');
      expect(textOf(element, '.banner.error')).toBe('The template needs a name.');
      details().nameChange.emit(' Kart night ');
      await changed();
      expect(element.querySelector('.banner.error')).toBeNull();
      await tap('Start event');
      expect(textOf(element, '.banner.error')).toBe('The agenda needs at least one match.');
      expect(element.querySelector('app-start-dialog')).toBeNull();
      await press('Add Quiz');
      expect(titles()).toEqual(['Break', 'Match 1 · Quiz']);
      expect(textsOf(element, 'app-agenda-list .time')).toEqual(['17:00', '17:10']);
      expect(textOf(element, '.agenda-summary')).toBe('1 match · 1 break · 17:00 – 17:35 approx.');

      const id = draft().id;
      bed.api.on(`PUT /api/admin/templates/${id}`, undefined);
      await tap('Save');
      const [put] = puts(id);
      expect(put.body).toMatchObject({ id, name: 'Kart night', plannedStartTime: '17:00:00' });
      expect(put.options).toMatchObject({ token: 'admin-token', requestId: expect.any(String) });
      expect(navigate).toHaveBeenCalledWith(['/admin/templates', id], {
        replaceUrl: true,
        queryParamsHandling: 'preserve',
      });
      expect(textOf(element, '.saved')).toBe('Saved');
      expect(textOf(element, 'h1')).toBe('Kart night');
      expect(textOf(element, '.sub')).toBe('Event template');

      // The new address shows the template it already has
      fixture.componentRef.setInput('template', id);
      await settle(fixture);
      expect(bed.api.sent(`GET /api/admin/templates/${id}`)).toEqual([]);
    });

    it('edits the details and the agenda of a template', async () => {
      await loadSample();
      expect(bed.api.sent(`GET ${templateUrl}`)[0].options).toEqual({ token: 'admin-token' });
      expect(textOf(element, 'h1')).toBe('Friday team building');
      expect(textOf(element, '.sub')).toBe('Event template');
      expect(titles()).toEqual([
        'Match 1 · Platformer race',
        'Break',
        'Match 2 · Platformer rematch',
      ]);
      expect(textsOf(element, 'app-agenda-list .time')).toEqual(['17:30', '17:55', '18:05']);
      expect(textOf(element, '.agenda-note')).toContain('Drag to reorder');

      details().descriptionChange.emit('Pizza');
      details().timeChange.emit('18:00');
      list().moved.emit({ from: 2, to: 0 });
      list().resized.emit({ id: 'ti3', seconds: 1800 });
      list().resized.emit({ id: 'ti2', seconds: 900 });
      list().removed.emit('ti1');
      await changed();
      expect(titles()).toEqual(['Match 1 · Platformer rematch', 'Break']);
      expect(textsOf(element, 'app-agenda-list .time')).toEqual(['18:00', '18:30']);
      expect(textOf(element, '.dirty')).toBe('Unsaved changes');

      bed.api.on(`PUT ${templateUrl}`, undefined);
      await tap('Save');
      expect(puts()[0].body).toMatchObject({
        description: 'Pizza',
        plannedStartTime: '18:00:00',
        agenda: [
          { id: 'ti3', game: { matchLength: '00:30:00' } },
          { id: 'ti2', breakDuration: '00:15:00' },
        ],
      });
      expect(navigate).not.toHaveBeenCalled();
      expect(element.querySelector('.dirty')).toBeNull();
      details().nameChange.emit('Friday 2');
      await changed();
      expect(element.querySelector('.saved')).toBeNull();
    });

    it('discards the changes of a new template', async () => {
      await create(newTemplateId);
      details().nameChange.emit('Kart night');
      await changed();
      await tap('Discard');
      expect(textOf(element, 'h1')).toBe('New event template');
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('discards the changes', async () => {
      await loadSample();
      list().removed.emit('ti1');
      await changed();
      await tap('Discard');
      expect(titles().length).toBe(3);
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('edits the rules of a match over the page', async () => {
      await loadSample('ti3');
      expect(textOf(element, '[role=dialog] h2')).toBe('Rules of Match 2 · Platformer rematch');
      child(RulesOverlay).gameChange.emit(gameDocument({ name: 'Rematch' }));
      await changed();
      expect(titles()[2]).toBe('Match 2 · Rematch');
      const back = vi.spyOn(TestBed.inject(Location), 'back');
      await tap('Done');
      // Opened with the address, so closing takes the parameter away
      expect(back).not.toHaveBeenCalled();
      expect(navigate).toHaveBeenLastCalledWith(
        [],
        expect.objectContaining({ queryParams: { rules: null }, replaceUrl: true }),
      );

      // "Edit rules" puts the match in the address
      clickButton(element.querySelector('app-agenda-list')!, 'Edit rules');
      expect(navigate).toHaveBeenLastCalledWith(
        [],
        expect.objectContaining({ queryParams: { rules: 'ti1' }, replaceUrl: false }),
      );
    });

    it('opens no rules for breaks or unknown items, and new matches have no saved rules', async () => {
      await loadSample('ti2');
      expect(element.querySelector('app-rules-overlay')).toBeNull();
      fixture.componentRef.setInput('rules', 'nope');
      await settle(fixture);
      expect(element.querySelector('app-rules-overlay')).toBeNull();
      await press('Add Quiz');
      fixture.componentRef.setInput('rules', draft().agenda[3].id);
      await settle(fixture);
      expect(child(RulesOverlay).savedRules()).toEqual(new Set());
    });

    it('opens the rules of the match whose game cannot be saved', async () => {
      bed.api.on(
        `GET ${templateUrl}`,
        templateDocument({
          agenda: [{ id: 'ti1', game: gameDocument({ name: ' ' }), breakDuration: null }],
        }),
      );
      await create('t-friday');
      details().nameChange.emit('Changed');
      await changed();
      await tap('Save');
      expect(textOf(element, '.banner.error')).toBe('The game needs a name.');
      expect(navigate).toHaveBeenLastCalledWith(
        [],
        expect.objectContaining({ queryParams: { rules: 'ti1' } }),
      );
      expect(puts()).toEqual([]);
    });

    it('keeps changes made while saving, and sends the same request again after a lost answer', async () => {
      await loadSample();
      details().nameChange.emit('One');
      await changed();
      const answer = later<unknown>();
      bed.api.on(`PUT ${templateUrl}`, () => answer.promise);
      await tap('Save');
      expect(button('Save')!.disabled).toBe(true);
      details().nameChange.emit('Two');
      await changed();
      answer.resolve(offline());
      await settle(fixture);
      expect(textOf(element, '.banner.error')).toContain('No connection');
      details().nameChange.emit('One');
      bed.api.on(`PUT ${templateUrl}`, undefined);
      await changed();
      // A save whose answer is lost is the same request
      const sent = later<unknown>();
      bed.api.on(`PUT ${templateUrl}`, () => sent.promise);
      await tap('Save');
      details().nameChange.emit('Three');
      await changed();
      sent.resolve(undefined);
      await settle(fixture);
      expect(puts()[1].options!.requestId).toBe(puts()[0].options!.requestId);
      expect(textOf(element, '.dirty')).toBe('Unsaved changes');
      expect(element.querySelector<HTMLInputElement>('app-event-details input')!.value).toBe(
        'Three',
      );

      // A refusal makes the next attempt a new request
      bed.api.on(`PUT ${templateUrl}`, refusal('template.maxTeams'));
      await tap('Save');
      expect(textOf(element, '.banner.error')).toBe('This version plays with two teams.');
      bed.api.on(`PUT ${templateUrl}`, undefined);
      await tap('Save');
      expect(puts()[3].options!.requestId).not.toBe(puts()[2].options!.requestId);
    });

    it('starts an event from the saved template', async () => {
      await loadSample();
      bed.api.on('POST /api/admin/templates/t-friday/start', undefined);
      await tap('Start event');
      const dialog = () => element.querySelector<HTMLElement>('[role=dialog]')!;
      expect(textOf(dialog(), '.dialog-text')).not.toContain('saved first');
      clickButton(dialog(), 'Start event');
      await settle(fixture);
      expect(element.querySelector('app-start-dialog')).toBeNull();
      const id = (
        bed.api.sent('POST /api/admin/templates/t-friday/start')[0].body as { eventId: string }
      ).eventId;
      expect(element.querySelector('.banner.success a')!.getAttribute('href')).toBe(
        `/screen/${id}`,
      );
      await tap('Close');
      expect(element.querySelector('.banner.success')).toBeNull();
      await tap('Start event');
      await tap('Cancel');
      expect(element.querySelector('app-start-dialog')).toBeNull();
    });

    it('saves the changes before starting', async () => {
      await loadSample();
      details().nameChange.emit('Friday cup');
      await changed();
      bed.api.on(`PUT ${templateUrl}`, undefined);
      bed.api.on('POST /api/admin/templates/t-friday/start', undefined);
      await tap('Start event');
      expect(textOf(element, '[role=dialog] .dialog-text')).toContain(
        'Unsaved changes are saved first.',
      );
      clickButton(element.querySelector('[role=dialog]')!, 'Start event');
      await settle(fixture);
      expect(bed.api.calls.filter((c) => c.method !== 'GET').map((c) => c.method)).toEqual([
        'PUT',
        'POST',
      ]);
      expect(textOf(element, '.banner.success span')).toContain('Friday cup');
    });

    it('saves on the version it read, and offers to load or overwrite one another window saved', async () => {
      bed.api.tag(`GET ${templateUrl}`, '"v1"');
      await loadSample();
      details().descriptionChange.emit('Edited in B');
      await changed();
      bed.api.on(`PUT ${templateUrl}`, refusal('template.changed', 409));
      await tap('Save');
      expect(puts()[0].options).toMatchObject({ ifMatch: '"v1"' });
      expect(textOf(element, '.banner.error span')).toBe(
        'This event template was saved in another window meanwhile. Load the saved version (your changes here are lost), or save yours over it.',
      );

      // Also when "Start event" saves first: the dialog says why, and the page offers the ways on
      bed.api.on('POST /api/admin/templates/t-friday/start', undefined);
      await tap('Start event');
      clickButton(element.querySelector('[role=dialog]')!, 'Start event');
      await settle(fixture);
      expect(textOf(element, '[role=dialog] .dialog-error')).toContain('another window');
      clickButton(element.querySelector('[role=dialog]')!, 'Cancel');
      await settle(fixture);
      expect(textOf(element, '.banner.error span')).toContain('another window');

      bed.api.on(`PUT ${templateUrl}`, undefined).tag(`PUT ${templateUrl}`, '"v3"');
      await tap('Save mine over it');
      expect(puts()[2].options).toMatchObject({ ifMatch: null });
      expect(textOf(element, '.saved')).toBe('Saved');
      details().nameChange.emit('Friday 3');
      await changed();
      bed.api.on(`PUT ${templateUrl}`, refusal('template.changed', 409));
      await tap('Save');
      expect(puts()[3].options).toMatchObject({ ifMatch: '"v3"' });
      bed.api.on(`GET ${templateUrl}`, templateDocument({ name: 'Friday (A)' }));
      await tap('Load the saved version');
      expect(element.querySelector('.banner')).toBeNull();
      expect(details().name()).toBe('Friday (A)');
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('says when the template is gone', async () => {
      bed.api.on(`GET ${templateUrl}`, refusal('template.notFound', 404));
      await create('t-friday');
      expect(textOf(element, '.banner.warning span')).toBe(
        'This template was removed. Restore it on the games and events page.',
      );
      expect(element.querySelector('.banner.warning a')!.getAttribute('href')).toBe('/admin');
      expect(element.querySelector('.editor')).toBeNull();
    });

    it('loads again after a failure, and shows the loading note meanwhile', async () => {
      bed.api.on(`GET ${templateUrl}`, offline());
      await create('t-friday');
      expect(textOf(element, '.banner.error')).toContain('No connection');
      bed.api.on(`GET ${templateUrl}`, () => later().promise);
      await tap('Try again');
      expect(textOf(element, '.loading')).toBe('Loading…');
      expect(element.querySelector('.banner.error')).toBeNull();
    });

    it('loads the games again after a failure', async () => {
      bed.api.on('GET /api/admin/games', offline());
      await loadSample();
      expect(textOf(element, 'app-add-panel .banner')).toContain('No connection');
      bed.api.on('GET /api/admin/games', [gameDocument()]);
      clickButton(element.querySelector('app-add-panel')!, 'Try again');
      await settle(fixture);
      expect(textsOf(element, 'app-add-panel .name')).toEqual(['Platformer race']);
    });

    it('asks before unsaved changes are left', async () => {
      await loadSample();
      expect(fixture.componentInstance.canLeave()).toBe(true);
      list().removed.emit('ti2');
      await changed();
      const leaving = fixture.componentInstance.canLeave() as Promise<boolean>;
      await settle(fixture);
      await tap('Discard and leave');
      expect(await leaving).toBe(true);
    });
  });

  it('is locked without the admin session', async () => {
    bed.api.on('GET /api/admin/pin', { isSet: true });
    await create(newTemplateId, 'x');
    expect(textOf(element, '.locked h2')).toBe('Editing is locked');
    expect(element.querySelector('.editor, app-rules-overlay')).toBeNull();
    expect(button('Start event')).toBeUndefined();
  });
});

describe('TemplatePage with the router', () => {
  it('moves a new template to its own address once saved, without asking about changes made meanwhile', async () => {
    const bed = new AdminBed([{ path: 'admin', children: adminRoutes }]);
    bed.unlock();
    bed.api.on('GET /api/admin/games', [gameDocument()]);
    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl('/admin/templates/new', TemplatePage);
    const element = harness.routeNativeElement!;
    const details = () =>
      harness.routeDebugElement!.query(By.directive(EventDetails))
        .componentInstance as EventDetails;
    details().nameChange.emit('Kart night');
    element.querySelector<HTMLElement>('[aria-label="Add Platformer race"]')!.click();
    await settle(harness.fixture);
    const id = (page as unknown as { draft: () => TemplateDocument }).draft().id;
    const answer = later<unknown>();
    bed.api.on(`PUT /api/admin/templates/${id}`, () => answer.promise);
    clickButton(element, 'Save');
    await settle(harness.fixture);
    details().descriptionChange.emit('Typed while saving');
    await settle(harness.fixture);
    answer.resolve(undefined);
    await settle(harness.fixture);

    expect(bed.router.url).toBe(`/admin/templates/${id}`);
    expect(element.querySelector('[role=dialog]')).toBeNull();
    expect(harness.routeDebugElement!.componentInstance).toBe(page);
    expect(textOf(element, '.dirty')).toBe('Unsaved changes');
    expect(details().description()).toBe('Typed while saving');
  });
});
