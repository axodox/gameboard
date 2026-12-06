import { TestBed } from '@angular/core/testing';
import { BreakdownRow } from './breakdown';
import { RowIcon } from './row-icon';

describe('RowIcon', () => {
  it.each<[BreakdownRow['icon'], string, string]>([
    ['check', 'svg.check', ''],
    ['cross', 'svg.cross', ''],
    ['plus', '', '+'],
    ['minus', '', '−'],
  ])('shows the %s icon', async (icon, selector, text) => {
    const fixture = TestBed.createComponent(RowIcon);
    fixture.componentRef.setInput('icon', icon);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.classList.contains(icon)).toBe(true);
    expect(host.getAttribute('aria-hidden')).toBe('true');
    if (selector) expect(host.querySelector(selector)).not.toBeNull();
    expect(host.textContent!.trim()).toBe(text);
  });
});
