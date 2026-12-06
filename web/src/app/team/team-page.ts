import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { LiveConnection } from '../core/live/live-connection';
import { ConnectionOverlay } from '../shared/connection-overlay/connection-overlay';
import { TeamDraft } from './form/team-draft';
import { ScoreQueue } from './play/score-queue';
import { TeamContext } from './team-context';

/**
 * The team controller (`/team/:event`): the shell of its screens (team list and sign in, team setup and edit,
 * scoring, waiting screens). It follows the event live for all of them, keeps the drafts while the phone goes from
 * screen to screen, and shows the connection popups.
 */
@Component({
  selector: 'app-team-page',
  imports: [RouterOutlet, ConnectionOverlay],
  providers: [LiveConnection, TeamContext, ScoreQueue, TeamDraft],
  template: `
    <router-outlet />
    <app-connection-overlay
      audience="team"
      [teamName]="context.teamName()"
      (signInAgain)="signInAgain()"
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamPage {
  /** The event id of the address. */
  readonly event = input.required<string>();

  protected readonly context = inject(TeamContext);
  private readonly queue = inject(ScoreQueue);
  private readonly router = inject(Router);

  constructor() {
    effect(() => this.context.open(this.event()));
  }

  /** "Sign in again": the ended session is forgotten, and the phone shows the team list. */
  protected signInAgain(): void {
    this.queue.clear();
    this.context.signOut();
    void this.router.navigate(['/team', this.event()]);
  }
}
