import { TestBed } from '@angular/core/testing';
import { GameDocument } from '../../core/api/library';
import { gameDocument } from '../../../testing/admin';
import { clickButton, settle, textOf, textsOf } from '../../../testing/team';
import { AddPanel, addedBreakMinutes } from './add-panel';

describe('AddPanel', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<AddPanel>>;
  let element: HTMLElement;
  let events: unknown[][];

  const create = async (games: GameDocument[] | null, error: string | null = null) => {
    fixture = TestBed.createComponent(AddPanel);
    fixture.componentRef.setInput('games', games);
    fixture.componentRef.setInput('error', error);
    events = [];
    const component = fixture.componentInstance;
    component.addMatch.subscribe((game) => events.push(['match', game.id]));
    component.addBreak.subscribe((seconds) => events.push(['break', seconds]));
    component.retry.subscribe(() => events.push(['retry']));
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };

  it('lists the active games, and adds matches and breaks', async () => {
    await create([
      gameDocument(),
      gameDocument({
        id: 'g-quiz',
        name: 'Quiz',
        hotSeatInterval: '00:00:00',
        spySwapInterval: '00:00:00',
      }),
      gameDocument({ id: 'g-old', name: 'Old', isActive: false }),
    ]);
    expect(textsOf(element, '.name')).toEqual(['Platformer race', 'Quiz']);
    expect(textsOf(element, '.game .sub')).toEqual([
      'Hot seat · 60 s · spies · 25 min',
      'Teams play together · 25 min',
    ]);
    expect(element.querySelector('.loading, .note, .banner')).toBeNull();
    element.querySelector<HTMLButtonElement>('[aria-label="Add Quiz"]')!.click();
    expect(addedBreakMinutes).toEqual([5, 10, 15]);
    element.querySelector<HTMLButtonElement>('[aria-label="Add a 10 minute break"]')!.click();
    expect(textsOf(element, '.breaks .btn')).toEqual(['5 min', '10 min', '15 min']);
    expect(events).toEqual([
      ['match', 'g-quiz'],
      ['break', 600],
    ]);
  });

  it('says when the library has no games', async () => {
    await create([gameDocument({ isActive: false })]);
    expect(textOf(element, '.note')).toBe(
      'The library has no games yet. Add them on the games and events page.',
    );
  });

  it('shows the loading note, then why the games could not be loaded', async () => {
    await create(null);
    expect(textOf(element, '.loading')).toBe('Loading…');
    expect(element.querySelector('.note')).toBeNull();
    fixture.componentRef.setInput('error', 'No connection');
    await settle(fixture);
    expect(element.querySelector('.loading')).toBeNull();
    expect(textOf(element, '.banner span')).toBe('No connection');
    clickButton(element, 'Try again');
    expect(events).toEqual([['retry']]);
  });
});
