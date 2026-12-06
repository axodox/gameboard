import { TestBed } from '@angular/core/testing';
import { settle } from '../../../testing/team';
import { gameIconNames, gameIcons, GameIcon } from './icons';

describe('GameIcon', () => {
  const create = async (icon: string, size?: number) => {
    const fixture = TestBed.createComponent(GameIcon);
    fixture.componentRef.setInput('icon', icon);
    if (size) fixture.componentRef.setInput('size', size);
    await settle(fixture);
    return fixture.nativeElement as HTMLElement;
  };

  it('draws the icons of the picker', async () => {
    expect(gameIconNames).toEqual(Object.keys(gameIcons));
    const element = await create('mountain', 40);
    expect(element.querySelector('path')!.getAttribute('d')).toBe(gameIcons['mountain']);
    expect(element.getAttribute('aria-hidden')).toBe('true');
    expect(element.style.getPropertyValue('--size')).toBe('40px');
  });

  it('shows other icons as they are', async () => {
    const element = await create('🏁');
    expect(element.querySelector('svg')).toBeNull();
    expect(element.textContent!.trim()).toBe('🏁');
    expect(element.style.getPropertyValue('--size')).toBe('48px');
  });
});
