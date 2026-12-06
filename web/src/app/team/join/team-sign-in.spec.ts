import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MockInstance } from 'vitest';
import { deferred } from '../../../testing/fake-hub';
import { clickButton, settle, TeamBed, textOf } from '../../../testing/team';
import { eventId, eventView, team } from '../../../testing/views';
import { ApiError } from '../../core/api/api-error';
import { tickMs } from '../../core/live/server-clock';
import { TeamContext } from '../team-context';
import { TeamSignIn } from './team-sign-in';

describe('TeamSignIn', () => {
  let bed: TeamBed;
  let context: TeamContext;
  let navigate: MockInstance;
  let fixture: ReturnType<typeof TestBed.createComponent<TeamSignIn>>;
  let element: HTMLElement;

  beforeEach(() => {
    bed = new TeamBed();
    context = bed.context;
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  const create = async (id = team().id) => {
    fixture = TestBed.createComponent(TeamSignIn);
    fixture.componentRef.setInput('team', id);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const stable = () => settle(fixture);
  const enter = async (pin: string) => {
    for (const digit of pin) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: digit, bubbles: true, cancelable: true }));
    }
    await stable();
  };
  const submit = () => element.querySelector<HTMLButtonElement>('.submit')!;
  const dots = () => element.querySelectorAll('app-pin-dots .on').length;
  const message = () => textOf(element, '.message');

  it('waits for the event', async () => {
    await create();
    expect(element.querySelector('h1')).toBeNull();
    expect(element.querySelector('.intro')).toBeNull();
    expect(element.querySelector('button.btn')).toBeNull();
    clickButton(element, '');
    expect(navigate).toHaveBeenCalledWith(['/team', '']);
  });

  it('leads back to the list when the team is not in the event', async () => {
    await bed.open(eventView());
    await create('other');
    expect(textOf(element, '.intro')).toBe(
      'This team is not in the event (any more). Pick your team from the list.',
    );
    clickButton(element, 'Back to the team list');
    expect(navigate).toHaveBeenCalledWith(['/team', eventId]);
  });

  it('signs in with the PIN, once for a double tap', async () => {
    const answer = deferred<void>();
    const signIn = vi.spyOn(context, 'signIn').mockReturnValue(answer.promise);
    await bed.open(eventView());
    await create();
    expect(textOf(element, '.sub')).toBe('Sign in to');
    expect(textOf(element, 'h1')).toBe('Team Orange');
    expect(textOf(element, '.prompt')).toBe('Enter the team PIN');
    expect(textOf(element, '.forgot')).toBe('Forgot the PIN? Ask the organizer to reset it.');
    expect(message()).toBe('');
    expect(submit().disabled).toBe(true);

    await enter('11111');
    expect(dots()).toBe(5);
    expect(submit().disabled).toBe(true);
    await enter('1');
    expect(submit().disabled).toBe(false);
    submit().click();
    submit().click();
    await stable();
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(signIn).toHaveBeenCalledWith(team(), '111111');
    expect(textOf(element, '.submit')).toBe('Checking…');

    answer.resolve();
    await stable();
    expect(message()).toBe('Signed in');
    expect(element.querySelector('.message.ok')).not.toBeNull();
    expect(element.querySelector('app-pin-keypad')).toBeNull();
    expect(element.querySelector('.forgot')).toBeNull();
    clickButton(element, 'Continue to the team controller');
    expect(navigate).toHaveBeenCalledWith(['/team', eventId]);
  });

  it('starts over after a wrong PIN, and keeps the PIN without a connection', async () => {
    const signIn = vi
      .spyOn(context, 'signIn')
      .mockRejectedValueOnce(new ApiError(400, { status: 400, code: 'pin.wrong', attemptsLeft: 4 }))
      .mockRejectedValueOnce(new ApiError(0, null));
    await bed.open(eventView());
    await create();
    await enter('123456');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await stable();
    expect(message()).toBe('Wrong PIN · 4 attempts left');
    expect(element.querySelector('.message.error')).not.toBeNull();
    expect(dots()).toBe(0);
    await enter('1');
    expect(message()).toBe('');

    await enter('23456');
    submit().click();
    await stable();
    expect(signIn).toHaveBeenCalledTimes(2);
    expect(message()).toContain('No connection');
    expect(dots()).toBe(6);
  });

  it('counts down a lockout after too many wrong PINs, with the keypad waiting', async () => {
    const signIn = vi
      .spyOn(context, 'signIn')
      .mockRejectedValueOnce(new ApiError(429, { status: 429, code: 'pin.locked', retryAfterSeconds: 34 }));
    await bed.open(eventView());
    await create();
    await enter('123456');
    submit().click();
    await stable();
    expect(message()).toBe('Too many attempts · try again in 0:34');
    expect(element.querySelector('.message.error')).not.toBeNull();
    expect(dots()).toBe(0);
    // Digits do not hide the lockout, and nothing is sent until it is over
    await enter('123456');
    expect(dots()).toBe(0);
    expect(submit().disabled).toBe(true);

    const tick = async (ms: number) => {
      bed.now += ms;
      await new Promise((resolve) => setTimeout(resolve, tickMs + 10));
      await stable();
    };
    await tick(15_000);
    expect(message()).toBe('Too many attempts · try again in 0:19');
    await tick(19_000);
    expect(message()).toBe('');
    expect(element.querySelector('.message.error')).toBeNull();
    await enter('123456');
    expect(dots()).toBe(6);
    expect(submit().disabled).toBe(false);
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it('counts down a lockout which began before the page was opened (a reload)', async () => {
    await bed.open(eventView());
    await create();
    bed.http
      .expectOne(`/api/events/${eventId}/teams/${team().id}/pin`)
      .flush({ isSet: true, retryAfterSeconds: 20 });
    await stable();
    expect(message()).toBe('Too many attempts · try again in 0:20');
    await enter('123456');
    expect(dots()).toBe(0);
    expect(submit().disabled).toBe(true);
  });

  it('sets a new PIN after a reset, entered twice', async () => {
    const setPin = vi.spyOn(context, 'setPin').mockResolvedValue();
    await bed.open(eventView({ teams: [team({ isPinSet: false })] }));
    await create();
    expect(textOf(element, '.sub')).toBe('New PIN for');
    expect(textOf(element, '.intro')).toContain('The organizer reset this team’s PIN.');
    expect(element.querySelector('.forgot')).toBeNull();
    expect(textOf(element, '.prompt')).toBe('Choose a new PIN (at least 6 digits)');
    expect(message()).toBe('Step 1 of 2');
    expect(textOf(element, '.submit')).toBe('Next');

    await enter('123456');
    submit().click();
    await stable();
    expect(textOf(element, '.prompt')).toBe('Enter the same PIN again');
    expect(message()).toBe('Step 2 of 2');
    expect(textOf(element, '.submit')).toBe('Set PIN');
    expect(dots()).toBe(0);

    await enter('654321');
    submit().click();
    await stable();
    expect(message()).toBe('The PINs did not match · choose it again');
    expect(textOf(element, '.prompt')).toBe('Choose a new PIN (at least 6 digits)');
    expect(setPin).not.toHaveBeenCalled();

    await enter('123456');
    submit().click();
    await stable();
    await enter('123456');
    submit().click();
    await stable();
    expect(setPin).toHaveBeenCalledWith(team({ isPinSet: false }), '123456');
    expect(message()).toBe('PIN set · you are signed in');
    expect(element.querySelector('.intro')).toBeNull();
  });

  it('starts the entry over when the PIN is reset (or set elsewhere) meanwhile', async () => {
    await bed.open(eventView());
    await create();
    await enter('123');
    await bed.push(eventView({ teams: [team({ isPinSet: false })] }), fixture);
    expect(dots()).toBe(0);
    expect(textOf(element, '.prompt')).toBe('Choose a new PIN (at least 6 digits)');
    await enter('123456');
    submit().click();
    await stable();
    await bed.push(eventView(), fixture);
    expect(textOf(element, '.prompt')).toBe('Enter the team PIN');
    expect(dots()).toBe(0);
  });
});
