import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '../core/i18n/pipes';
import { PhoneLayout } from '../shared/phone-layout/phone-layout';
import { TeamJoin } from './join/team-join';
import { TeamScoring } from './play/team-scoring';
import { TeamWaiting } from './play/team-waiting';
import { TeamContext } from './team-context';

/**
 * The start screen of the team controller: the team list until the phone signs in; then the scoring screen while
 * a match runs, and the waiting screen of the event's phase otherwise. It switches on its own as the event goes on.
 */
@Component({
  selector: 'app-team-home',
  imports: [TeamJoin, TeamScoring, TeamWaiting, PhoneLayout, TranslatePipe],
  template: `
    @switch (screen()) {
      @case ('join') {
        <app-team-join />
      }
      @case ('scoring') {
        <app-team-scoring />
      }
      @case ('waiting') {
        <app-team-waiting />
      }
      @default {
        <app-phone-layout>
          <p class="loading">{{ 'common.loading' | t }}</p>
        </app-phone-layout>
      }
    }
  `,
  styles: `
    .loading {
      margin: auto;
      color: var(--text-3);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamHome {
  private readonly context = inject(TeamContext);

  protected readonly screen = computed(() => {
    if (!this.context.token()) return 'join';
    const view = this.context.view();
    // The public view of the moment before signing in is not the team's
    if (view?.role !== 'team') return 'loading';
    return view.phase === 'matchRunning' || view.phase === 'matchPaused' ? 'scoring' : 'waiting';
  });
}
