import { TestBed } from '@angular/core/testing';
import { gameDocument } from '../../../testing/admin';
import { clickButton, settle, textOf } from '../../../testing/team';
import { GameDocument } from '../../core/api/library';
import { RulesOverlay } from './rules-overlay';

describe('RulesOverlay', () => {
  it('edits the match copy of the game, and closes', async () => {
    const fixture = TestBed.createComponent(RulesOverlay);
    fixture.componentRef.setInput('title', 'Rules of Match 2 · Platformer race');
    fixture.componentRef.setInput('game', gameDocument());
    fixture.componentRef.setInput('savedRules', new Set(['r-coins']));
    const changes: GameDocument[] = [];
    let closed = 0;
    fixture.componentInstance.gameChange.subscribe((game) => changes.push(game));
    fixture.componentInstance.closed.subscribe(() => closed++);
    const element = fixture.nativeElement as HTMLElement;
    document.body.appendChild(element);
    await settle(fixture);

    expect(textOf(element, 'h2')).toBe('Rules of Match 2 · Platformer race');
    expect(element.querySelector('.fill')).not.toBeNull();
    const name = element.querySelector<HTMLInputElement>('.general input')!;
    name.value = 'Platformer cup';
    name.dispatchEvent(new Event('input'));
    expect(changes.map((game) => game.name)).toEqual(['Platformer cup']);
    clickButton(element, 'Done');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toBe(2);
    element.remove();
  });
});
