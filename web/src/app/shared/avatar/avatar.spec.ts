import { TestBed } from '@angular/core/testing';
import { Avatar, initial } from './avatar';

describe('Avatar', () => {
  it('shows the initial of a member without a photo, in a pale ring of the team color', async () => {
    const fixture = TestBed.createComponent(Avatar);
    fixture.componentRef.setInput('name', ' émese');
    fixture.componentRef.setInput('color', '#FF8A3D');
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent!.trim()).toBe('É');
    expect(host.style.width).toBe('40px');
    expect(host.style.fontSize).toBe('16px');
    expect(host.style.borderColor).toBe('rgb(255, 208, 177)');
    expect(host.style.boxShadow).toBe('');
    expect(host.querySelector('img')).toBeNull();

    fixture.componentRef.setInput('photo', '/api/events/e/photos/p.jpg');
    fixture.componentRef.setInput('off', true);
    fixture.componentRef.setInput('size', 64);
    fixture.componentRef.setInput('glow', 'red');
    await fixture.whenStable();
    expect(host.querySelector('img')!.getAttribute('src')).toBe('/api/events/e/photos/p.jpg');
    expect(host.classList).toContain('off');
    expect(host.style.borderColor).toBe('var(--line)');
    expect(host.style.height).toBe('64px');
    expect(host.style.boxShadow).toBe('0 0 18px red');
  });

  it('takes the first letter, also of an emoji or an empty name', () => {
    expect(initial('anna')).toBe('A');
    expect(initial('🦊 Fox')).toBe('🦊');
    expect(initial('  ')).toBe('?');
  });
});
