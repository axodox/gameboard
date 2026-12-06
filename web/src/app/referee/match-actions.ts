import { inject, Injectable } from '@angular/core';
import { MatchView } from '../core/api/models';
import { I18n } from '../core/i18n/i18n';
import { RefereeContext } from './referee-context';

/** Minutes of overtime the tie prompt offers. */
export const overtimeMinutes: readonly number[] = [2, 5];
/** Minutes the referee can add to resume a match whose time ran out (without a tie). */
export const resumeMinutes: readonly number[] = [2, 5, 10];

/**
 * The commands on a match which ended, shared by the event control and certification screens: resume (with time
 * after the time ran out, as overtime on a tie) and abandon.
 */
@Injectable()
export class MatchActions {
  private readonly context = inject(RefereeContext);
  private readonly i18n = inject(I18n);

  /** The match cannot simply continue: its time ran out, so resuming adds time. */
  timedOut(match: MatchView): boolean {
    return match.endReason === 'timeUp' || match.timeLeftSeconds <= 0;
  }

  /** "Resume match" / "Undo": the time continues from where it stopped. Resolves true once it runs again. */
  resume(): Promise<boolean> {
    return this.context.tap('resume', 'POST', '/match/resume', { addSeconds: 0 });
  }

  /** "+2 min overtime" on a tie, or "+5 min" to resume a match whose time ran out. */
  addTime(match: MatchView, minutes: number): Promise<boolean> {
    const tie = match.isTiePending;
    return this.context.confirm(
      {
        title: this.i18n.t(tie ? 'match.overtimeTitle' : 'match.resumeTitle', { minutes }),
        detail: this.i18n.t(tie ? 'match.overtimeDetail' : 'match.resumeDetail', { minutes }),
        slideLabel: this.i18n.t(tie ? 'match.overtimeSlide' : 'match.resumeSlide'),
        color: 'var(--yellow)',
        tint: 'rgba(255, 210, 122, 0.16)',
      },
      'POST',
      '/match/resume',
      { addSeconds: minutes * 60 },
    );
  }

  /** "Abandon match…": its scores count for nobody and the next break starts. */
  abandon(match: MatchView): Promise<boolean> {
    return this.context.confirm(
      {
        title: this.i18n.t('match.abandonTitle', { number: match.number }),
        detail: this.i18n.t('match.abandonDetail'),
        slideLabel: this.i18n.t('match.abandonSlide'),
        color: 'var(--red)',
        tint: 'rgba(255, 107, 122, 0.18)',
      },
      'POST',
      '/match/abandon',
    );
  }
}
