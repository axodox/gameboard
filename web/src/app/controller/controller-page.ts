import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { TranslatePipe } from '../core/i18n/pipes';
import { LiveConnection } from '../core/live/live-connection';
import { SessionStore } from '../core/session/session-store';
import { ConnectionOverlay } from '../shared/connection-overlay/connection-overlay';
import { LanguageToggle } from '../shared/language-toggle/language-toggle';
import { PhoneLayout } from '../shared/phone-layout/phone-layout';

/**
 * The referee phone (`/referee/:event`). This first version follows the event live: in the referee's view when the
 * phone has a referee session, else in the public view; the referee controller (M7) replaces it with its sign in and
 * screens.
 */
@Component({
  selector: 'app-controller-page',
  imports: [PhoneLayout, LanguageToggle, ConnectionOverlay, TranslatePipe],
  providers: [LiveConnection],
  template: `
    <app-phone-layout>
      <header>
        <div class="top">
          <span class="sub"
            >{{ live.view()?.name ?? ('app.name' | t) }} · {{ 'referee.word' | t }}</span
          >
          <app-language-toggle />
        </div>
        <h1 class="num">{{ live.view()?.name ?? '' }}</h1>
        @if (live.view()?.role === 'referee') {
          <span class="signed-in">{{ 'referee.signedIn' | t }}</span>
        }
      </header>
      @if (live.view()) {
        <p class="card">{{ 'referee.placeholder' | t }}</p>
      } @else {
        <p class="loading">{{ 'common.loading' | t }}</p>
      }
    </app-phone-layout>
    <app-connection-overlay audience="referee" (signInAgain)="signOut()" />
  `,
  styles: `
    header {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 12px;
      /* Names of up to 40 characters without a space break anywhere rather than run off the screen */
      overflow-wrap: anywhere;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .sub {
      min-width: 0;
      font-size: 13px;
      color: var(--text-3);
    }
    .signed-in {
      font-size: 14px;
      color: var(--green);
    }
    h1 {
      margin: 0;
      font-size: 28px;
      font-weight: 700;
    }
    p {
      margin: 0;
      font-size: 15px;
      line-height: 1.45;
      color: var(--text-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ControllerPage {
  /** The event id of the address. */
  readonly event = input.required<string>();

  protected readonly live = inject(LiveConnection);
  private readonly sessions = inject(SessionStore);
  /** Bumped when the stored session changes, so the token is read again. */
  private readonly signIns = signal(0);

  private readonly token = computed(() => {
    this.signIns();
    return this.sessions.token('referee', this.event());
  });

  constructor() {
    effect(() => {
      const [event, token] = [this.event(), this.token()];
      untracked(() => this.live.start(event, token ? 'referee' : 'screen', token));
    });
  }

  /** "Sign in again": forgets the ended session, the phone follows the public view until it signs in. */
  protected signOut(): void {
    this.sessions.forget('referee', this.event());
    this.signIns.update((n) => n + 1);
  }
}
