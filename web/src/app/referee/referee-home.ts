import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '../core/i18n/pipes';
import { PhoneLayout } from '../shared/phone-layout/phone-layout';
import { RefereeControl } from './control/referee-control';
import { RefereeLive } from './live/referee-live';
import { RefereeContext } from './referee-context';

/**
 * The start screen of the referee controller: the live match screen while a match runs (also during a break in
 * it), and the event control screen otherwise. It switches on its own as the event goes on.
 */
@Component({
  selector: 'app-referee-home',
  imports: [RefereeControl, RefereeLive, PhoneLayout, TranslatePipe],
  template: `
    @switch (screen()) {
      @case ('live') {
        <app-referee-live />
      }
      @case ('control') {
        <app-referee-control />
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
export class RefereeHome {
  private readonly context = inject(RefereeContext);

  protected readonly screen = computed(() => {
    // The public view of the moment after signing in is not the referee's
    const phase = this.context.referee()?.phase;
    if (!phase) return 'loading';
    return phase === 'matchRunning' || phase === 'matchPaused' ? 'live' : 'control';
  });
}
