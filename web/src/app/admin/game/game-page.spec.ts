import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { MockInstance } from 'vitest';
import { GameDocument } from '../../core/api/library';
import {
  AdminBed,
  gameDocument,
  later,
  offline,
  refusal,
  ruleDocument,
  templateDocument,
} from '../../../testing/admin';
import { clickButton, settle, textOf } from '../../../testing/team';
import { adminRoutes } from '../admin.routes';
import { GamePage } from './game-page';

describe('GamePage', () => {
  let bed: AdminBed;
  let fixture: ReturnType<typeof TestBed.createComponent<GamePage>>;
  let element: HTMLElement;
  let navigate: MockInstance;
  const gameUrl = '/api/admin/games/g-platformer';

  beforeEach(() => {
    bed = new AdminBed();
    navigate = vi.spyOn(bed.router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => element.remove());

  const create = async (id: string) => {
    fixture = TestBed.createComponent(GamePage);
    fixture.componentRef.setInput('game', id);
    element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);
  };
  const tap = async (text: string) => {
    clickButton(element, text);
    await settle(fixture);
  };
  const typeName = async (text: string, selector = '.general input') => {
    const input = element.querySelector<HTMLInputElement>(selector)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
  };
  const saveButton = () =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent!.trim() === 'Save game',
    )!;
  const puts = () => bed.api.sent(`PUT ${gameUrl}`);
  const loadSample = async (templates = [templateDocument()]) => {
    bed.api.on(`GET ${gameUrl}`, gameDocument());
    bed.api.on('GET /api/admin/templates', templates);
    await create('g-platformer');
  };

  describe('unlocked', () => {
    beforeEach(() => bed.unlock());

    it('creates a game, which gets its own address once saved', async () => {
      await create('new');
      expect(textOf(element, 'h1')).toBe('New game');
      expect(textOf(element, '.sub')).toBe('New game · not saved yet');
      expect(saveButton().disabled).toBe(true);
      expect(bed.api.calls).toEqual([]);

      await tap('+ Add rule');
      await tap('Save game');
      expect(textOf(element, '.banner.error')).toBe('The game needs a name.');
      await typeName('  Kart cup ');
      expect(element.querySelector('.banner.error')).toBeNull();
      await tap('Save game');
      expect(textOf(element, '.banner.error')).toBe('Every rule needs a name.');
      await typeName('Laps', '.rule-editor input');
      const id = (fixture.componentInstance as unknown as { draft: () => GameDocument }).draft().id;
      bed.api.on(`PUT /api/admin/games/${id}`, undefined);
      await tap('Save game');
      const [put] = bed.api.sent(`PUT /api/admin/games/${id}`);
      expect(put.body).toMatchObject({ id, name: 'Kart cup', rules: [{ name: 'Laps' }] });
      expect(put.options).toMatchObject({ token: 'admin-token', requestId: expect.any(String) });
      expect(navigate).toHaveBeenCalledWith(['/admin/games', id], { replaceUrl: true });
      expect(textOf(element, '.saved')).toBe('Saved');
      expect(textOf(element, 'h1')).toBe('Kart cup');
      expect(textOf(element, '.sub')).toBe('Not used in any event template yet');

      // The new address shows the game it already has
      fixture.componentRef.setInput('game', id);
      await settle(fixture);
      expect(bed.api.calls.length).toBe(1);
    });

    it('shows where a game is used, and saves its changes', async () => {
      await loadSample([
        templateDocument(),
        templateDocument({ id: 't2' }),
        templateDocument({ id: 't3', agenda: [] }),
      ]);
      expect(textOf(element, 'h1')).toBe('Platformer race');
      expect(textOf(element, '.sub')).toBe(
        'Used in 2 event templates · started events keep their own copy',
      );
      expect(bed.api.calls[0].options).toEqual({ token: 'admin-token' });
      await typeName('Platformer');
      expect(textOf(element, '.dirty')).toBe('Unsaved changes');
      bed.api.on(`PUT ${gameUrl}`, undefined);
      await tap('Save game');
      expect(puts().length).toBe(1);
      expect(navigate).not.toHaveBeenCalled();
      expect(element.querySelector('.dirty')).toBeNull();
      expect(textOf(element, '.saved')).toBe('Saved');
      await typeName('Platformer 2');
      expect(element.querySelector('.saved')).toBeNull();
    });

    it('saves on the version it read, and offers to load or overwrite one another window saved', async () => {
      bed.api.tag(`GET ${gameUrl}`, '"v1"');
      await loadSample();
      await typeName('Platformer (B)');
      const answer = later<unknown>();
      bed.api.on(`PUT ${gameUrl}`, () => answer.promise);
      await tap('Save game');
      expect(textOf(element, '.dirty')).toBe('Saving…');
      answer.resolve(refusal('game.changed', 409));
      await settle(fixture);
      expect(puts()[0].options).toMatchObject({ ifMatch: '"v1"' });
      expect(textOf(element, '.banner.error span')).toBe(
        'This game was saved in another window meanwhile. Load the saved version (your changes here are lost), or save yours over it.',
      );
      expect(textOf(element, '.dirty')).toBe('Unsaved changes');

      // Saving over it sends no version; the next save is made on the new one
      bed.api.on(`PUT ${gameUrl}`, undefined).tag(`PUT ${gameUrl}`, '"v3"');
      await tap('Save mine over it');
      expect(puts()[1].options).toMatchObject({ ifMatch: null });
      expect(element.querySelector('.banner')).toBeNull();
      expect(textOf(element, '.saved')).toBe('Saved');
      await typeName('Platformer (B2)');
      bed.api.on(`PUT ${gameUrl}`, refusal('game.changed', 409));
      await tap('Save game');
      expect(puts()[2].options).toMatchObject({ ifMatch: '"v3"' });

      // Loading the saved version drops the draft; an edit clears the question
      await typeName('Platformer (B3)');
      expect(element.querySelector('.banner')).toBeNull();
      await tap('Save game');
      bed.api
        .on(`GET ${gameUrl}`, gameDocument({ name: 'Platformer (A)' }))
        .tag(`GET ${gameUrl}`, '"v4"');
      await tap('Load the saved version');
      expect(element.querySelector('.banner')).toBeNull();
      expect(element.querySelector<HTMLInputElement>('.general input')!.value).toBe(
        'Platformer (A)',
      );
      expect(element.querySelector('.dirty')).toBeNull();
      await typeName('Platformer (A2)');
      bed.api.on(`PUT ${gameUrl}`, undefined);
      await tap('Save game');
      expect(puts()[4].options).toMatchObject({ ifMatch: '"v4"' });
    });

    it('discards the changes of a new game', async () => {
      await create('new');
      await typeName('Kart cup');
      await tap('Discard');
      expect(element.querySelector<HTMLInputElement>('.general input')!.value).toBe('');
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('discards the changes', async () => {
      await loadSample();
      expect(textOf(element, '.sub')).toBe(
        'Used in 1 event template · started events keep their own copy',
      );
      await typeName('Changed');
      await tap('Discard');
      expect(element.querySelector<HTMLInputElement>('.general input')!.value).toBe(
        'Platformer race',
      );
      expect(element.querySelector('.dirty')).toBeNull();
    });

    it('selects the rule with a problem', async () => {
      const off = ruleDocument({ id: 'r-off', name: '', isActive: false });
      bed.api.on(`GET ${gameUrl}`, gameDocument({ rules: [...gameDocument().rules, off] }));
      bed.api.on('GET /api/admin/templates', []);
      await create('g-platformer');
      await typeName('Changed');
      await tap('Save game');
      expect(textOf(element, '.banner.error')).toBe('Every rule needs a name.');
      expect(element.querySelector('.rule[aria-pressed="true"].removed')).not.toBeNull();
    });

    it('keeps changes made while saving, and sends the same request again after a lost answer', async () => {
      await loadSample();
      await typeName('Platformer one');
      const answer = later<unknown>();
      bed.api.on(`PUT ${gameUrl}`, () => answer.promise);
      await tap('Save game');
      expect(saveButton().disabled).toBe(true);
      await typeName('Platformer two');
      answer.resolve(offline());
      await settle(fixture);
      expect(textOf(element, '.banner.error')).toContain('No connection');
      bed.api.on(`PUT ${gameUrl}`, offline());
      await typeName('Platformer one');
      await tap('Save game');
      expect(puts()[1].options!.requestId).toBe(puts()[0].options!.requestId);

      // A refusal makes the next attempt a new request
      bed.api.on(`PUT ${gameUrl}`, refusal('rule.deleted'));
      await tap('Save game');
      expect(textOf(element, '.banner.error')).toContain('saved in another window');
      bed.api.on(`PUT ${gameUrl}`, () => later().promise);
      await tap('Save game');
      expect(puts()[3].options!.requestId).not.toBe(puts()[2].options!.requestId);
    });

    it('keeps what was typed while the save was on its way', async () => {
      await loadSample();
      await typeName('Platformer one');
      const answer = later<unknown>();
      bed.api.on(`PUT ${gameUrl}`, () => answer.promise);
      await tap('Save game');
      await typeName('Platformer two');
      answer.resolve(undefined);
      await settle(fixture);
      expect(textOf(element, '.dirty')).toBe('Unsaved changes');
      expect(element.querySelector<HTMLInputElement>('.general input')!.value).toBe(
        'Platformer two',
      );
    });

    it('says when the game is gone', async () => {
      bed.api.on(`GET ${gameUrl}`, refusal('game.notFound', 404));
      bed.api.on('GET /api/admin/templates', []);
      await create('g-platformer');
      expect(textOf(element, '.banner.warning span')).toContain('This game was not found');
      expect(element.querySelector('.banner.warning a')!.getAttribute('href')).toBe('/admin');
      expect(element.querySelector('app-game-editor')).toBeNull();
    });

    it('loads again after a failure', async () => {
      bed.api.on(`GET ${gameUrl}`, offline());
      bed.api.on('GET /api/admin/templates', []);
      await create('g-platformer');
      expect(textOf(element, '.banner.error')).toContain('No connection');
      bed.api.on(`GET ${gameUrl}`, gameDocument());
      await tap('Try again');
      expect(element.querySelector('app-game-editor')).not.toBeNull();
      expect(element.querySelector('.banner.error')).toBeNull();
    });

    it('shows the loading note meanwhile', async () => {
      bed.api.on(`GET ${gameUrl}`, () => later().promise);
      bed.api.on('GET /api/admin/templates', []);
      await create('g-platformer');
      expect(textOf(element, '.loading')).toBe('Loading…');
    });

    it('asks before unsaved changes are left', async () => {
      await loadSample();
      expect(fixture.componentInstance.canLeave()).toBe(true);
      await typeName('Changed');
      const leaving = fixture.componentInstance.canLeave() as Promise<boolean>;
      await settle(fixture);
      await tap('Discard and leave');
      expect(await leaving).toBe(true);
    });
  });

  it('is locked without the admin session, and keeps the draft', async () => {
    bed.api.on('GET /api/admin/pin', { isSet: true });
    await create('new');
    expect(textOf(element, '.locked h2')).toBe('Editing is locked');
    expect(element.querySelector('app-game-editor')).toBeNull();
    expect(saveButton()).toBeUndefined();
  });
});

describe('GamePage with the router', () => {
  let bed: AdminBed;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    bed = new AdminBed([{ path: 'admin', children: adminRoutes }]);
    bed.unlock();
    harness = await RouterTestingHarness.create();
  });

  const element = () => harness.routeNativeElement!;
  const type = async (selector: string, text: string) => {
    const field = element().querySelector<HTMLInputElement>(selector)!;
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await settle(harness.fixture);
  };

  it('moves a new game to its own address once saved, without asking about changes made meanwhile', async () => {
    const page = await harness.navigateByUrl('/admin/games/new', GamePage);
    await type('.general input', 'Kart cup');
    await settle(harness.fixture);
    const id = (page as unknown as { draft: () => GameDocument }).draft().id;
    const answer = later<unknown>();
    bed.api.on(`PUT /api/admin/games/${id}`, () => answer.promise);
    clickButton(element(), 'Save game');
    await settle(harness.fixture);
    await type('.general textarea', 'Typed while saving');
    answer.resolve(undefined);
    await settle(harness.fixture);

    expect(bed.router.url).toBe(`/admin/games/${id}`);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(harness.routeDebugElement!.componentInstance).toBe(page);
    expect(textOf(element(), '.dirty')).toBe('Unsaved changes');
    expect(element().querySelector<HTMLTextAreaElement>('.general textarea')!.value).toBe(
      'Typed while saving',
    );
    // Leaving afterwards still asks (the navigation waits for the answer, so the page is not waited for)
    const leaving = bed.router.navigateByUrl('/admin');
    await settle();
    expect(textOf(element(), '[role=dialog] h2')).toBe('Leave without saving?');
    clickButton(element(), 'Keep editing');
    expect(await leaving).toBe(false);
    expect(bed.router.url).toBe(`/admin/games/${id}`);
  });
});
