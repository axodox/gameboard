import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '../core/i18n/pipes';
import { LiveConnection } from '../core/live/live-connection';
import { ConnectionOverlay } from '../shared/connection-overlay/connection-overlay';
import { MatchActions } from './match-actions';
import { RefereeContext } from './referee-context';
import { returnScreens } from './sign-in/referee-sign-in';

/**
 * The referee controller (`/referee/:event`): the shell of its screens (sign in, event control, live match,
 * certification, agenda). It follows the event live for all of them and shows the connection popups and, over every
 * screen, why a quick action failed.
 */
@Component({
  selector: 'app-referee-page',
  imports: [RouterOutlet, ConnectionOverlay, TranslatePipe],
  providers: [LiveConnection, RefereeContext, MatchActions],
  template: `
    <router-outlet />
    @if (context.notice(); as notice) {
      <div class="notice" role="alert">
        <span class="text">{{ notice }}</span>
        <button type="button" (click)="context.dismissNotice()">{{ 'common.ok' | t }}</button>
      </div>
    }
    <app-connection-overlay audience="referee" (signInAgain)="signInAgain()" />
  `,
  styles: `
    /* At the top of the screen, over the page: seen without scrolling */
    .notice {
      position: fixed;
      top: max(12px, env(safe-area-inset-top));
      left: 12px;
      right: 12px;
      z-index: 40;
      max-width: 496px;
      margin: 0 auto;
      padding: 12px 12px 12px 16px;
      border-radius: 16px;
      border: 1px solid rgba(255, 107, 122, 0.5);
      background: var(--surface);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      gap: 12px;
      animation: drop 0.2s ease-out;
    }
    .text {
      flex: 1;
      min-width: 0;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.4;
      color: var(--red);
      overflow-wrap: anywhere;
    }
    button {
      flex: none;
      height: 44px;
      padding: 0 18px;
      border: none;
      border-radius: 12px;
      background: var(--surface-2);
      color: var(--text);
      font-size: 15px;
      font-weight: 600;
    }
    @keyframes drop {
      from {
        transform: translateY(-120%);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefereePage {
  /** The event id of the address. */
  readonly event = input.required<string>();

  protected readonly context = inject(RefereeContext);
  private readonly router = inject(Router);

  constructor() {
    effect(() => this.context.open(this.event()));
  }

  /**
   * "Sign in again": the ended session is forgotten and the phone shows the PIN entry, which returns to the
   * certification or the agenda editor if the phone was there (their drafts are kept on the phone).
   */
  protected signInAgain(): void {
    this.context.signOut();
    const screen = this.router.url.split(/[?#]/)[0].split('/').pop()!;
    void this.router.navigate(['/referee', this.event(), 'sign-in'], {
      queryParams: { then: returnScreens.includes(screen) ? screen : undefined },
    });
  }
}
