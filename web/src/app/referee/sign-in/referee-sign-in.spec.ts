import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MockInstance } from 'vitest';
import { RefereeBed } from '../../../testing/referee';
import { clickButton, settle, textOf } from '../../../testing/team';
import { eventId, eventView } from '../../../testing/views';
import { RefereeContext } from '../referee-context';
import { RefereeSignIn } from './referee-sign-in';

describe('RefereeSignIn', () => {
  let bed: RefereeBed;
  let context: RefereeContext;
  let navigate: MockInstance;
  let fixture: ReturnType<typeof TestBed.createComponent<RefereeSignIn>>;
  let element: HTMLElement;

  beforeEach(() => {
    bed = new RefereeBed();
    context = bed.context;
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  const create = async () => {
    fixture = TestBed.createComponent(RefereeSignIn);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const enter = async (pin: string) => {
    for (const digit of pin) {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: digit, bubbles: true, cancelable: true }),
      );
    }
    await settle(fixture);
  };
  const submit = async () => {
    element.querySelector<HTMLButtonElement>('.submit')!.click();
    await settle(fixture);
  };

  it('waits for the event', async () => {
    await create();
    expect(textOf(element, '.sub')).toBe('· Referee');
    expect(textOf(element, '.loading')).toBe('Loading…');
    expect(element.querySelector('h1, app-pin-keypad')).toBeNull();
  });

  it('sets the referee PIN, entered twice, while none is set', async () => {
    const setPin = vi.spyOn(context, 'setPin').mockResolvedValue();
    await bed.open(eventView());
    await create();
    expect(textOf(element, '.sub')).toBe('Friday team building · Referee');
    expect(textOf(element, 'h1')).toBe('Set the referee PIN');
    expect(textOf(element, '.intro')).toContain('Whoever sets it becomes the referee');
    expect(textOf(element, '.prompt')).toBe('Choose a PIN (at least 6 digits)');
    expect(textOf(element, '.footnote')).toBe(
      'Lost PINs can be reset by the organizer on the event admin page.',
    );
    await enter('123456');
    await submit();
    expect(textOf(element, '.prompt')).toBe('Enter the same PIN again');
    await enter('123456');
    expect(textOf(element, '.submit')).toBe('Set PIN');
    await submit();
    expect(setPin).toHaveBeenCalledWith('123456');
    // The view says the PIN is set from now on: the screen still says it was set here
    await bed.push(eventView({ isRefereePinSet: true }), fixture);
    expect(textOf(element, '.message')).toBe('PIN set · you are signed in');
    expect(textOf(element, 'h1')).toBe('Set the referee PIN');
    expect(element.querySelector('.intro, .footnote, app-pin-keypad')).toBeNull();
    clickButton(element, 'Continue to referee controls');
    expect(navigate).toHaveBeenCalledWith(['/referee', eventId]);
  });

  it('signs in with the referee PIN once it is set', async () => {
    const signIn = vi.spyOn(context, 'signIn').mockResolvedValue();
    await bed.open(eventView({ isRefereePinSet: true }));
    await create();
    expect(textOf(element, 'h1')).toBe('Referee sign in');
    expect(element.querySelector('.intro')).toBeNull();
    expect(textOf(element, '.prompt')).toBe('Enter the referee PIN');
    expect(textOf(element, '.footnote')).toContain('signs out the referee’s other phone');
    await enter('999999');
    // Enter submits, like the button
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle(fixture);
    expect(signIn).toHaveBeenCalledWith('999999');
    expect(textOf(element, '.message')).toBe('Signed in');
  });

  it('returns to the screen the phone was signed out on ("Sign in again" there)', async () => {
    vi.spyOn(context, 'signIn').mockResolvedValue();
    await bed.open(eventView({ isRefereePinSet: true }));
    await create();
    fixture.componentRef.setInput('then', 'certify');
    await enter('999999');
    await submit();
    clickButton(element, 'Continue to referee controls');
    expect(navigate).toHaveBeenCalledWith(['/referee', eventId, 'certify']);

    // Only to the screens of the referee
    fixture.componentRef.setInput('then', 'elsewhere');
    clickButton(element, 'Continue to referee controls');
    expect(navigate).toHaveBeenLastCalledWith(['/referee', eventId]);
  });

  it('counts down a lockout which began before the page was opened (a reload)', async () => {
    const signIn = vi.spyOn(context, 'signIn');
    await bed.open(eventView({ isRefereePinSet: true }));
    await create();
    expect(textOf(element, '.message')).toBe('');
    bed.http
      .expectOne(`/api/events/${eventId}/referee/pin`)
      .flush({ isSet: true, retryAfterSeconds: 42 });
    await settle(fixture);
    expect(textOf(element, '.message')).toBe('Too many attempts · try again in 0:42');
    await enter('999999');
    expect(element.querySelector<HTMLButtonElement>('.submit')!.disabled).toBe(true);
    expect(signIn).not.toHaveBeenCalled();
  });

  it('takes the PIN at once when signing in is not locked, or the server cannot say', async () => {
    await bed.open(eventView({ isRefereePinSet: true }));
    await create();
    bed.http
      .expectOne(`/api/events/${eventId}/referee/pin`)
      .flush({ isSet: true, retryAfterSeconds: null });
    await settle(fixture);
    await enter('999999');
    expect(element.querySelector<HTMLButtonElement>('.submit')!.disabled).toBe(false);

    await create();
    bed.http
      .expectOne(`/api/events/${eventId}/referee/pin`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle(fixture);
    expect(textOf(element, '.message')).toBe('');
  });
});
