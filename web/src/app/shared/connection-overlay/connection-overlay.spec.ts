import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { I18n } from '../../core/i18n/i18n';
import { LiveConnection, LiveState } from '../../core/live/live-connection';
import { Audience, ConnectionOverlay } from './connection-overlay';

/** The signals of a live connection the popups read. */
class FakeLive {
  readonly state = signal<LiveState>('connected');
  readonly attempt = signal(0);
  readonly retryIn = signal<number | null>(null);
  readonly endedCode = signal<string | null>(null);
}

@Component({
  imports: [ConnectionOverlay],
  providers: [{ provide: LiveConnection, useClass: FakeLive }],
  template: `<app-connection-overlay
    [audience]="audience()"
    teamName="Team Orange"
    (signInAgain)="signIns = signIns + 1"
  />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly audience = signal<Audience>('team');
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
    await show('ended', { code: 'session.invalid', audience: 'referee' });
    expect(text('#live-text')).toContain('reset the referee PIN');
    // Admin sessions are not limited to one browser: any end is the admin PIN reset
    await show('ended', { code: 'session.revoked', audience: 'admin' });
    expect(text('#live-text')).toContain('The admin PIN was reset');
    expect(text('button.action')).toBe('Sign in again');
  });

  it('tells that the event was removed, with the way back where there is one', async () => {
    await show('ended', { code: 'event.notFound' });
    expect(text('#live-title')).toBe('Event not found');
    expect(element.querySelector('.action')).toBeNull();

    await show('ended', { code: 'event.notFound', audience: 'admin' });
    expect(element.querySelector('a.action')?.getAttribute('href')).toBe('/admin');

    await show('ended', { code: 'request.invalid', audience: 'screen' });
    expect(text('#live-title')).toBe('Event not found');
    expect(text('a.action')).toBe('Games and events');
  });
});
