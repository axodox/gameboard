import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n/i18n';
import { PinDots, PinKeypad } from './pin-keypad';

@Component({
  imports: [PinKeypad, PinDots],
  template: `
    <input id="name" />
    <app-pin-dots [length]="pin().length" [error]="error()" />
    <app-pin-keypad [(pin)]="pin" [disabled]="disabled()" (submitted)="submits = submits + 1" />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly pin = signal('');
  readonly disabled = signal(false);
  readonly error = signal(false);
  submits = 0;
}

describe('PinKeypad', () => {
  let host: Host;
  let element: HTMLElement;
  let fixture: ReturnType<typeof TestBed.createComponent<Host>>;

  beforeEach(async () => {
    localStorage.clear();
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  const key = (label: string) =>
    element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const press = (k: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
    const event = new KeyboardEvent('keydown', {
      key: k,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  };
  const dots = () => Array.from(element.querySelectorAll('app-pin-dots span'));

  it('enters digits with the keys and deletes the last one', async () => {
    expect(key('Delete digit').disabled).toBe(true);
    key('Digit 1').click();
    key('Digit 2').click();
    key('Digit 0').click();
    expect(host.pin()).toBe('120');
    await fixture.whenStable();
    expect(key('Delete digit').disabled).toBe(false);
    key('Delete digit').click();
    expect(host.pin()).toBe('12');
    expect(element.querySelector('app-pin-keypad')?.getAttribute('aria-label')).toBe('PIN keypad');
    expect(element.querySelectorAll('app-pin-keypad button').length).toBe(11);
  });

  it('takes at most 12 digits', async () => {
    host.pin.set('12345678901');
    await fixture.whenStable();
    key('Digit 5').click();
    await fixture.whenStable();
    expect(host.pin()).toBe('123456789015');
    expect(key('Digit 5').disabled).toBe(true);
    press('7');
    expect(host.pin()).toBe('123456789015');
  });

  it('works with a keyboard', () => {
    expect(press('4').defaultPrevented).toBe(true);
    press('2');
    expect(host.pin()).toBe('42');
    press('Backspace');
    expect(host.pin()).toBe('4');
    expect(press('a').defaultPrevented).toBe(false);
    expect(host.pin()).toBe('4');
  });

  it('submits with Enter once the PIN is long enough', async () => {
    host.pin.set('12345');
    await fixture.whenStable();
    press('Enter');
    expect(host.submits).toBe(0);
    host.pin.set('123456');
    await fixture.whenStable();
    press('Enter');
    expect(host.submits).toBe(1);
  });

  it('leaves typing in text fields and shortcuts alone', () => {
    press('5', {}, element.querySelector('#name')!);
    press('5', { ctrlKey: true });
    press('5', { metaKey: true });
    press('5', { altKey: true });
    expect(host.pin()).toBe('');
  });

  it('leaves the keys to a modal dialog over the page', () => {
    const sheet = document.createElement('section');
    sheet.setAttribute('aria-modal', 'true');
    document.body.append(sheet);
    expect(press('5').defaultPrevented).toBe(false);
    press('Enter');
    expect(host.pin()).toBe('');
    sheet.remove();
    press('5');
    expect(host.pin()).toBe('5');
  });

  it('takes nothing while disabled', async () => {
    host.pin.set('123456');
    host.disabled.set(true);
    await fixture.whenStable();
    expect(key('Digit 1').disabled).toBe(true);
    expect(key('Delete digit').disabled).toBe(true);
    press('1');
    press('Backspace');
    press('Enter');
    expect(host.pin()).toBe('123456');
    expect(host.submits).toBe(0);
  });

  it('shows at least 6 dots, filled for the digits entered, red on an error', async () => {
    expect(dots().length).toBe(6);
    expect(element.querySelector('app-pin-dots')?.getAttribute('aria-label')).toBe(
      '0 digits entered',
    );
    host.pin.set('1');
    await fixture.whenStable();
    expect(element.querySelector('app-pin-dots')?.getAttribute('aria-label')).toBe(
      '1 digit entered',
    );
    host.pin.set('12345678');
    host.error.set(true);
    await fixture.whenStable();
    expect(dots().length).toBe(8);
    expect(dots().filter((d) => d.classList.contains('on')).length).toBe(8);
    expect(dots()[0].classList.contains('error')).toBe(true);

    TestBed.inject(I18n).use('hu');
    await fixture.whenStable();
    expect(element.querySelector('app-pin-dots')?.getAttribute('aria-label')).toBe(
      '8 számjegy megadva',
    );
    expect(key('Számjegy: 1')).not.toBeNull();
  });
});
