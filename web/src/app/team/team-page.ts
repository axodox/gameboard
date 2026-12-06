import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '../core/i18n/pipes';
import { LiveConnection } from '../core/live/live-connection';
import { ConnectionOverlay } from '../shared/connection-overlay/connection-overlay';
import { TeamDraft } from './form/team-draft';
import { ScoreQueue } from './play/score-queue';
import { TeamContext } from './team-context';

/**
 * The team controller (`/team/:event`): the shell of its screens (team list and sign in, team setup and edit,
 * scoring, waiting screens). It follows the event live for all of them, keeps the drafts while the phone goes from
 * screen to screen, and shows the connection popups and the taps the server refused (on every screen: a match which
 * ended replaces the scoring screen, and the team must still learn that its last taps did not count).
 */
@Component({
  selector: 'app-team-page',
  imports: [RouterOutlet, ConnectionOverlay, TranslatePipe],
  providers: [LiveConnection, TeamContext, ScoreQueue, TeamDraft],
  template: `
    <router-outlet />
    @if (queue.refused(); as refused) {
      <div class="refused" role="alert">
        <div class="texts">
          <span class="title">{{ 'scoring.notCounted' | t: { count: refused.count, reason: refused.reason } }}</span>
          <span>{{ 'scoring.tellReferee' | t }}</span>
        </div>
        <button type="button" (click)="queue.dismiss()">{{ 'common.ok' | t }}</button>
      </div>
    }
    <app-connection-overlay audience="team" [teamName]="context.teamName()" (signInAgain)="signInAgain()">
      @if (queue.unsent() > 0) {
        <span class="unsent">{{ 'scoring.unsent' | t: { count: queue.unsent() } }}</span>
      }
    </app-connection-overlay>
  `,
  styles: `
    /* At the top of the screen, over the page: seen without scrolling */
    .refused {
      position: fixed;
      top: max(12px, env(safe-area-inset-top));
      left: 12px;
      right: 12px;
      z-index: 40;
      max-width: 496px;
      margin: 0 auto;
      padding: 12px 12px 12px 16px;
      border-radius: 16px;
      border: 1px solid rgba(255, 210, 122, 0.5);
      background: var(--surface);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      gap: 12px;
      animation: drop 0.2s ease-out;
    }
    .texts {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 13px;
      line-height: 1.4;
      color: var(--text-2);
      overflow-wrap: anywhere;
    }
    .title {
      font-size: 15px;
      font-weight: 600;
      color: var(--yellow);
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
    .unsent {
      font-size: 14px;
      font-weight: 600;
      line-height: 1.45;
      color: var(--yellow);
    }
    @keyframes drop {
      from {
        transform: translateY(-120%);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamPage {
  /** The event id of the address. */
  readonly event = input.required<string>();

  protected readonly context = inject(TeamContext);
  protected readonly queue = inject(ScoreQueue);
  private readonly draft = inject(TeamDraft);
  private readonly router = inject(Router);

  constructor() {
    effect(() => this.context.open(this.event()));
  }

  /**
   * "Sign in again": the ended session, its unsent taps (the popup said how many) and its edit draft are forgotten
   * (another phone may have changed the team meanwhile, and saving the old list would undo that), and the phone
   * shows the PIN entry of its team (the team list if it never saw its team).
   */
  protected signInAgain(): void {
    const team = this.context.teamId();
    this.queue.clear();
    this.draft.discard();
    this.context.signOut();
    void this.router.navigate(team ? ['/team', this.event(), 'sign-in', team] : ['/team', this.event()]);
  }
}
