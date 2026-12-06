import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { I18n } from '../../core/i18n/i18n';
import { LiveConnection, LiveState } from '../../core/live/live-connection';
import { Audience, ConnectionOverlay, movedHintAttempt } from './connection-overlay';

/** The signals of a live connection the popups read. */
class FakeLive {
  readonly state = signal<LiveState>('connected');
  readonly lookingAgain = signal(false);
  retries = 0;
  retryNow(): void {
    this.retries++;
  }
  readonly attempt = signal(0);
  readonly retryIn = signal<number | null>(null);
  readonly endedCode = signal<string | null>(null);
}

@Component({
  imports: [ConnectionOverlay],
  providers: [{ provide: LiveConnection, useClass: FakeLive }],
  template: `<app-connection-overlay
    [audience]="audience()"
    [teamName]="teamName()"
    (signInAgain)="signIns = signIns + 1"
  />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly audience = signal<Audience>('team');
  readonly teamName = signal('Team Orange');
  signIns = 0;
}

describe('ConnectionOverlay', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<Host>>;
  let live: FakeLive;
  let element: HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(Host);
    live = fixture.debugElement.children[0].injector.get(LiveConnection) as unknown as FakeLive;
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  const show = async (
    state: LiveState,
    changes: { attempt?: number; retryIn?: number | null; code?: string; audience?: Audience } = {},
  ) => {
    live.state.set(state);
    live.attempt.set(changes.attempt ?? 0);
    live.retryIn.set(changes.retryIn ?? null);
    live.endedCode.set(changes.code ?? null);
    if (changes.audience) fixture.componentInstance.audience.set(changes.audience);
    await fixture.whenStable();
  };
  const dialog = () => element.querySelector<HTMLElement>('[role=alertdialog]');
  const text = (selector: string) => element.querySelector(selector)?.textContent?.trim();

  it('shows nothing while connected or connecting', async () => {
    expect(dialog()).toBeNull();
    await show('connecting');
    expect(dialog()).toBeNull();
    await show('idle');
    expect(dialog()).toBeNull();
  });

  it('shows Reconnecting with the attempt and the countdown', async () => {
    await show('reconnecting', { attempt: 3, retryIn: 4 });
    expect(text('#live-title')).toBe('Reconnecting…');
    expect(text('#live-text')).toContain('Scores you entered are kept on the phone');
    expect(text('.status')).toBe('Attempt 3 · retrying in 4 s');

    await show('reconnecting', { attempt: 3, retryIn: null });
    expect(text('.status')).toBe('Attempt 3 · connecting…');
  });

  it('says what to do if the website moved, after a few attempts', async () => {
    await show('reconnecting', { attempt: movedHintAttempt - 1, retryIn: 8 });
    expect(element.querySelector('.moved')).toBeNull();

    await show('reconnecting', { attempt: movedHintAttempt, retryIn: 10 });
    expect(text('.moved')).toBe(
      "Still no connection? If the organizer changed the website's address, scan the QR code again.",
    );
    await show('reconnecting', { attempt: movedHintAttempt, retryIn: 10, audience: 'referee' });
    expect(text('.moved')).toContain('scan the QR code again');
    await show('reconnecting', { attempt: movedHintAttempt, retryIn: 10, audience: 'screen' });
    expect(text('.moved')).toContain('open this page again at the new address');
    await show('reconnecting', { attempt: movedHintAttempt, retryIn: 10, audience: 'admin' });
    expect(text('.moved')).toContain('open this page again at the new address');

    TestBed.inject(I18n).use('hu');
    await fixture.whenStable();
    expect(text('.moved')).toContain('nyisd meg újra az oldalt az új címen');
  });

  it('words Reconnecting for each screen', async () => {
    await show('reconnecting', { attempt: 1, retryIn: 1, audience: 'referee' });
    expect(text('#live-text')).toContain('Nothing you confirmed is lost');
    await show('reconnecting', { attempt: 1, retryIn: 1, audience: 'admin' });
    expect(text('#live-text')).toContain('This page lost its connection');
    await show('reconnecting', { attempt: 1, retryIn: 1, audience: 'screen' });
    expect(text('#live-text')).toContain('The scoreboard lost its connection');
    expect(element.querySelector('app-connection-overlay')?.classList.contains('screen')).toBe(
      true,
    );

    TestBed.inject(I18n).use('hu');
    await fixture.whenStable();
    expect(text('#live-title')).toBe('Újracsatlakozás…');
    expect(text('.status')).toBe('1. próbálkozás · újra 1 mp múlva');
  });

  it('tells a team phone that it was signed in on another phone', async () => {
    await show('ended', { code: 'session.revoked' });
    expect(text('#live-title')).toBe('Signed in on another phone');
    expect(text('#live-text')).toContain('Team Orange was opened on another phone');
    element.querySelector<HTMLButtonElement>('button.action')!.click();
    expect(fixture.componentInstance.signIns).toBe(1);

    // Without the name of the team (a phone which never got its view)
    fixture.componentInstance.teamName.set('');
    await fixture.whenStable();
    expect(text('#live-text')).toMatch(/^This team was opened on another phone/);
    TestBed.inject(I18n).use('hu');
    await fixture.whenStable();
    expect(text('#live-text')).toMatch(/^A csapatot megnyitották egy másik telefonon/);
  });

  it('tells the referee phone that it was signed in on another phone', async () => {
    await show('ended', { code: 'session.revoked', audience: 'referee' });
    expect(text('#live-text')).toContain('Someone signed in as referee on another phone');
    expect(text('button.action')).toBe('Sign in again');
  });

  it('asks to sign in again when the session ended', async () => {
    await show('ended', { code: 'session.ended' });
    expect(text('#live-title')).toBe('Signed out');
    expect(text('#live-text')).toContain('reset the team PIN');
    await show('ended', { code: 'session.ended', audience: 'referee' });
    expect(text('#live-text')).toContain('reset the referee PIN');
    // Admin sessions are not limited to one browser: any end is the admin PIN reset
    await show('ended', { code: 'session.revoked', audience: 'admin' });
    expect(text('#live-text')).toContain('The admin PIN was reset');
    expect(text('button.action')).toBe('Sign in again');
  });

  it('says that a session which is not valid here needs a new sign in', async () => {
    for (const code of ['session.invalid', 'session.forbidden']) {
      await show('ended', { code });
      expect(text('#live-title')).toBe('Signed out');
      expect(text('#live-text')).toBe(
        'This sign in is not valid for this event on this server. Sign in again.',
      );
      expect(text('button.action')).toBe('Sign in again');
    }
  });

  it('tells that the event was removed, with Try again and the way back where there is one', async () => {
    await show('ended', { code: 'event.notFound' });
    expect(text('#live-title')).toBe('Event not found');
    expect(element.querySelector('svg circle')).not.toBeNull();
    expect(element.querySelector('a.action')).toBeNull();
    const retry = element.querySelector<HTMLButtonElement>('button.action')!;
    expect(retry.textContent?.trim()).toBe('Try again');
    retry.click();
    expect(live.retries).toBe(1);
    live.lookingAgain.set(true);
    await fixture.whenStable();
    expect(retry.disabled).toBe(true);

    await show('ended', { code: 'event.notFound', audience: 'admin' });
    expect(element.querySelector('a.action')?.getAttribute('href')).toBe('/admin');

    await show('ended', { code: 'request.invalid', audience: 'screen' });
    expect(text('#live-title')).toBe('Event not found');
    expect(text('a.action')).toBe('Games and events');
    expect(text('button.action')).toBe('Try again');
  });

  it('shows a phone for the ended sessions', async () => {
    await show('ended', { code: 'session.revoked' });
    expect(element.querySelector('svg rect')).not.toBeNull();
    expect(element.querySelector('svg circle')).toBeNull();
  });
});
