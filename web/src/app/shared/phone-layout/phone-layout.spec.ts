import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PhoneLayout } from './phone-layout';

@Component({
  imports: [PhoneLayout],
  template: `<app-phone-layout
    ><h1>Title</h1>
    <p>Text</p>
    <button footer>Sign in</button></app-phone-layout
  >`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {}

describe('PhoneLayout', () => {
  it('puts the content in the scroll area and the footer controls at the bottom', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.content h1')?.textContent).toBe('Title');
    expect(element.querySelector('.content p')).not.toBeNull();
    expect(element.querySelector('.content button')).toBeNull();
    expect(element.querySelector('.footer button')?.textContent).toBe('Sign in');
  });
});
