import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { LiveConnection } from '../../core/live/live-connection';

interface EndedTexts {
  title: TranslationKey;
  text: TranslationKey;
  eventGone: boolean;
}

/** Who a page is for: picks the texts of the popups, and `screen` sizes them for the big screen (HUD rem). */
export type Audience = 'screen' | 'team' | 'referee' | 'admin';

/**
 * From this reconnect attempt on (about 15 s without the server) the popup also says what to do if the website
 * moved: after a port change in the settings window the page keeps trying its old address for good.
 */
export const movedHintAttempt = 5;

/**
 * The popups of the live connection (`LiveConnection` of the page), over a dimmed page:
 * - "Reconnecting…" with the attempt and the countdown, which goes away on its own once the connection is back;
 *   after a few attempts also what to do if the website moved to another port;
 * - "Signed in on another phone" (or "Signed out" when the session ended or is not valid), with "Sign in again"
 *   (`signInAgain`);
 *   The page can add its own lines below the text (content projection), e.g. what it could not send.
 * - "Event not found" when the event was removed, with "Try again" (the page also looks again on its own, as the
 *   organizer may restore it) and, on the big screen and the admin pages, the way back to the games and events.
 */
@Component({
  selector: 'app-connection-overlay',
  imports: [TranslatePipe, RouterLink],
  host: { '[class.screen]': "audience() === 'screen'" },
  template: `
    @switch (live.state()) {
      @case ('reconnecting') {
        <div
          class="overlay delayed"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="live-title"
          aria-describedby="live-text"
        >
          <div class="panel">
            <span class="spinner" aria-hidden="true"></span>
            <span id="live-title" class="title num">{{ 'live.reconnecting' | t }}</span>
            <span id="live-text" class="text">{{ reconnectingText() | t }}</span>
            @if (live.attempt() >= movedHintAttempt) {
              <span class="text moved">{{ movedText() | t }}</span>
            }
            <span class="status num" aria-live="polite">
              @if (live.retryIn(); as seconds) {
                {{ 'live.retryIn' | t: { attempt: live.attempt(), seconds } }}
              } @else {
                {{ 'live.connecting' | t: { attempt: live.attempt() } }}
              }
            </span>
          </div>
        </div>
      }
      @case ('ended') {
        <div
          class="overlay ended"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="live-title"
          aria-describedby="live-text"
        >
          <div class="panel">
            @if (ended().eventGone) {
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="7"></circle>
                <path d="M20 20l-4-4M8.5 8.5l5 5M13.5 8.5l-5 5"></path>
              </svg>
            } @else {
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <rect x="6" y="2" width="12" height="20" rx="2.5"></rect>
                <path d="M10 18h4"></path>
              </svg>
            }
            <span id="live-title" class="title num">{{ ended().title | t }}</span>
            <span id="live-text" class="text">{{ ended().text | t: { team: teamName() } }}</span>
            <!-- What else the page lost with the connection, e.g. the team phone's unsent taps -->
            <ng-content />
            @if (ended().eventGone) {
              <button
                type="button"
                class="action"
                [disabled]="live.lookingAgain()"
                (click)="live.retryNow()"
              >
                {{ 'common.tryAgain' | t }}
              </button>
              @if (audience() === 'screen' || audience() === 'admin') {
                <a class="action secondary" routerLink="/admin">{{ 'live.toLibrary' | t }}</a>
              }
            } @else {
              <button type="button" class="action" (click)="signInAgain.emit()">
                {{ 'live.signInAgain' | t }}
              </button>
            }
          </div>
        </div>
      }
    }
  `,
  styles: `
    .overlay {
      position: fixed;
      inset: 0;
      z-index: 100;
      padding: 24px;
      background: var(--dim);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .ended {
      background: rgba(5, 7, 10, 0.8);
    }
    /* A connection which is back within a moment does not flash the popup (the page is blocked meanwhile) */
    .delayed {
      animation: appear 0.2s ease-out 0.4s both;
    }
    .panel {
      max-width: 400px;
      padding: 28px 24px;
      border-radius: 22px;
      background: var(--surface);
      border: 1px solid var(--surface-2);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      text-align: center;
    }
    .title {
      font-size: 22px;
      font-weight: 700;
    }
    .text {
      font-size: 14px;
      line-height: 1.45;
      color: var(--text-2);
    }
    .status {
      font-size: 13px;
      color: var(--text-4);
    }
    svg {
      width: 40px;
      height: 40px;
      fill: none;
      stroke: var(--yellow);
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .action {
      margin-top: 4px;
      height: 48px;
      padding: 0 20px;
      border: none;
      border-radius: 14px;
      background: var(--text);
      color: var(--bg);
      font-size: 15px;
      font-weight: 700;
      display: flex;
      align-items: center;
      text-decoration: none;
    }
    .action:disabled {
      opacity: 0.6;
    }
    .action.secondary {
      margin-top: 0;
      background: var(--surface-2);
      color: var(--text);
    }
    /* The big screen: the same popup, sized in HUD rem */
    :host(.screen) .panel {
      max-width: 38.75rem;
      padding: 2.5rem 3rem;
      border-radius: 1.75rem;
      gap: 1.125rem;
    }
    :host(.screen) .spinner,
    :host(.screen) svg {
      width: 3.5rem;
      height: 3.5rem;
      border-width: 0.3125rem;
    }
    :host(.screen) .title {
      font-size: 2.5rem;
    }
    :host(.screen) .text {
      font-size: 1.25rem;
      line-height: 1.5;
    }
    :host(.screen) .status {
      font-size: 1rem;
    }
    :host(.screen) .action {
      height: 3.5rem;
      padding: 0 1.75rem;
      border-radius: 1rem;
      font-size: 1.25rem;
    }
    @keyframes appear {
      from {
        opacity: 0;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConnectionOverlay {
  protected readonly live = inject(LiveConnection);

  readonly audience = input.required<Audience>();
  /** The team of a team phone, named in "Signed in on another phone". */
  readonly teamName = input('');
  /** "Sign in again": the page forgets the session and shows its sign in. */
  readonly signInAgain = output<void>();

  protected readonly reconnectingText = computed(
    () => `live.reconnecting.${this.audience()}` as TranslationKey,
  );
  protected readonly movedHintAttempt = movedHintAttempt;
  /** Phones scan the QR code of the new address; the big screen and the admin pages are opened at it. */
  protected readonly movedText = computed<TranslationKey>(() =>
    this.audience() === 'team' || this.audience() === 'referee'
      ? 'live.moved.phone'
      : 'live.moved.page',
  );

  /** The texts of an ended connection, and whether it ended because the event is gone (else: sign in again). */
  protected readonly ended = computed<EndedTexts>(() => {
    const code = this.live.endedCode();
    const audience = this.audience();
    if (code === 'event.notFound' || audience === 'screen') {
      // The screen view needs no session: only a removed event ends it
      return { title: 'live.eventGone.title', text: 'live.eventGone.text', eventGone: true };
    }
    if (code === 'session.revoked' && audience !== 'admin') {
      return {
        title: 'live.signedOut.title',
        // A phone opened with a session which was already revoked may not know its team
        text:
          audience === 'team' && !this.teamName()
            ? 'live.signedOut.anyTeam'
            : `live.signedOut.${audience}`,
        eventGone: false,
      };
    }
    // Admin sessions are not limited to one browser: any end is the admin PIN reset
    if (code === 'session.ended' || audience === 'admin') {
      return { title: 'live.ended.title', text: `live.ended.${audience}`, eventGone: false };
    }
    // Not signed by this server (new data, a reinstall), or the session of another event
    return { title: 'live.ended.title', text: 'live.invalid', eventGone: false };
  });
}
