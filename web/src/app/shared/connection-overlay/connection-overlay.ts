import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { LiveConnection } from '../../core/live/live-connection';

/** Who a page is for: picks the texts of the popups, and `screen` sizes them for the big screen (HUD rem). */
export type Audience = 'screen' | 'team' | 'referee' | 'admin';

/**
 * The popups of the live connection (`LiveConnection` of the page), over a dimmed page:
 * - "Reconnecting…" with the attempt and the countdown, which goes away on its own once the connection is back;
 * - "Signed in on another phone" (or "Signed out" when the session ended), with "Sign in again" (`signInAgain`);
 * - "Event not found" when the event was removed.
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
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <rect x="6" y="2" width="12" height="20" rx="2.5"></rect>
              <path d="M10 18h4"></path>
            </svg>
            <span id="live-title" class="title num">{{ ended().title | t }}</span>
            <span id="live-text" class="text">{{ ended().text | t: { team: teamName() } }}</span>
            @if (ended().action === 'signIn') {
              <button type="button" class="action" (click)="signInAgain.emit()">
                {{ 'live.signInAgain' | t }}
              </button>
            } @else if (ended().action === 'library') {
              <a class="action" routerLink="/admin">{{ 'live.toLibrary' | t }}</a>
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

  /** The texts and the way out of an ended connection. */
  protected readonly ended = computed(() => {
    const code = this.live.endedCode();
    const audience = this.audience();
    if (code === 'event.notFound' || audience === 'screen') {
      // The screen view needs no session: only a removed event ends it
      return {
        title: 'live.eventGone.title',
        text: 'live.eventGone.text',
        action: audience === 'screen' || audience === 'admin' ? 'library' : 'none',
      } as const;
    }
    if (code === 'session.revoked' && audience !== 'admin') {
      return {
        title: 'live.signedOut.title',
        text: `live.signedOut.${audience}`,
        action: 'signIn',
      } as const;
    }
    return { title: 'live.ended.title', text: `live.ended.${audience}`, action: 'signIn' } as const;
  });
}
