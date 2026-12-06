import { TestBed } from '@angular/core/testing';
import { clickButton, rule, textOf, textsOf } from '../../../testing/team';
import { MemberView } from '../../core/api/models';
import { WhoScored } from './who-scored';

describe('WhoScored', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<WhoScored>>;
  let element: HTMLElement;
  let picked: (string | null)[];
  let cancelled: number;
  const members = (count: number): MemberView[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `m${i + 1}`,
      name: `Member ${i + 1}`,
      isActive: true,
      photo: null,
      photoConsent: false,
    }));

  const create = async (count: number, points = 10) => {
    fixture = TestBed.createComponent(WhoScored);
    fixture.componentRef.setInput('rule', rule({ points }));
    fixture.componentRef.setInput('members', members(count));
    fixture.componentRef.setInput('color', '#FF8A3D');
    picked = [];
    cancelled = 0;
    fixture.componentInstance.picked.subscribe((id) => picked.push(id));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  };

  it('picks who scored, or the team only', async () => {
    await create(3);
    expect(textOf(element, 'h2')).toBe('Who scored?');
    expect(textOf(element, '.rule')).toBe('Coins collected · +10');
    expect(element.querySelector('.rule.negative')).toBeNull();
    expect(textsOf(element, '.member > span')).toEqual(['Member 1', 'Member 2', 'Member 3']);
    expect(element.querySelector('.swipe')).toBeNull();
    expect(document.activeElement).toBe(element.querySelector('.member'));
    element.querySelectorAll<HTMLButtonElement>('.member')[1].click();
    clickButton(element, 'Team only');
    expect(picked).toEqual(['m2', null]);
  });

  it('says to swipe when the members do not fit on the screen', async () => {
    // The test page has no layout: the row's widths are set by hand
    const widths = { scrollWidth: 300, clientWidth: 300 };
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => widths.scrollWidth);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => widths.clientWidth);
    await create(4);
    expect(element.querySelector('.swipe')).toBeNull();
    // A narrower phone, e.g. turned back to portrait
    widths.clientWidth = 280;
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();
    expect(textOf(element, '.swipe')).toBe('Swipe for more players');
    vi.restoreAllMocks();
  });

  it('cancels with the button, a tap outside or Escape', async () => {
    await create(5, -20);
    expect(element.querySelector('.rule.negative')).not.toBeNull();
    clickButton(element, 'Cancel');
    element.querySelector<HTMLElement>('.backdrop')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(cancelled).toBe(3);
    expect(picked).toEqual([]);
  });
});
