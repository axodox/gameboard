import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { RuleScoreView, RuleView } from '../../core/api/models';
import { formatClock } from '../../core/i18n/format';
import { I18n, TranslationParams } from '../../core/i18n/i18n';
import { ClockPipe, TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { secondsUntil, serverClock } from '../../core/live/server-clock';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { RefereeContext } from '../referee-context';
import { ScoreLine } from '../score-line';
import { Claims } from './claims';

/** The length of a break the referee starts during a match, in minutes (changed while it runs). */
export const matchBreakMinutes = 5;
/** The changes of the match time. */
export const timeSteps: readonly number[] = [-5, 5, 10, 15];
/** The changes of a running break. */
export const breakSteps: readonly number[] = [-1, 1, 5];

/** A cell of the team reports table. */
interface ReportCell {
  readonly points: string;
  readonly sub: string;
  readonly kind: '' | 'none' | 'claimed' | 'negative';
}

/**
 * The referee's live match screen: the time left with the time changes (or the break in the match with its
 * adjustments), the tie and "All teams finished" prompts, the reported objectives to decide, the provisional match
 * score with the team reports, and in the footer the break, the agenda and "End match".
 */
@Component({
  selector: 'app-referee-live',
  imports: [PhoneLayout, RouterLink, ScoreLine, Claims, TranslatePipe, ClockPipe],
  templateUrl: './referee-live.html',
  styleUrls: ['../referee-screen.css', './referee-live.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefereeLive {
  protected readonly context = inject(RefereeContext);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly now = serverClock();

  protected readonly timeSteps = timeSteps;
  protected readonly breakSteps = breakSteps;
  protected readonly reportsOpen = signal(false);

  // The screen is only shown in the referee's view while a match runs (or pauses)
  protected readonly view = computed(() => this.context.referee()!);
  protected readonly match = computed(() => this.view().match!);
  protected readonly teams = computed(() => this.view().teams);
  protected readonly paused = computed(() => this.match().status === 'paused');

  protected readonly subtitle = computed(() =>
    this.t('match.of', {
      number: this.match().number,
      count: this.view().agenda.filter((item) => item.kind === 'match').length,
    }),
  );
  protected readonly status = computed(() => {
    if (this.paused()) return { text: this.t('match.status.break'), class: 'yellow' };
    if (this.match().isOvertime) return { text: this.t('match.status.overtime'), class: 'yellow' };
    return { text: this.t('match.status.running'), class: '' };
  });

  /** The match time left, counting down while it runs. */
  protected readonly timeLeft = computed(() => {
    const match = this.match();
    const elapsed = this.paused() ? 0 : (this.now() - Date.parse(this.view().serverTime)) / 1000;
    return Math.max(0, match.timeLeftSeconds - elapsed);
  });
  protected readonly extension = computed(() => {
    const match = this.match();
    const change = Math.round(match.lengthSeconds - match.game.matchSeconds);
    const amount = formatClock(Math.abs(change));
    const extension =
      change === 0
        ? this.t('match.noExtension')
        : this.t(change > 0 ? 'match.extended' : 'match.shortened', {
            time: `${change > 0 ? '+' : '−'}${amount}`,
          });
    return this.t('match.planned', { planned: formatClock(match.game.matchSeconds), extension });
  });
  /** The break in the match which runs: its time left. */
  protected readonly pauseLeft = computed(() =>
    Math.max(0, secondsUntil(this.match().pause!.endAt, this.now())),
  );
  /** The time until the current hot seat round ends (a break starts then), null without hot seat. */
  private readonly roundLeft = computed(() => {
    const endsAt = this.match().round?.endsAt;
    return endsAt ? formatClock(secondsUntil(endsAt, this.now())) : null;
  });
  protected readonly breakNote = computed(() => {
    const queued = this.match().queuedPause;
    if (queued) {
      return {
        text: this.t('match.breakQueued', {
          left: formatClock(secondsUntil(queued.startAt, this.now())),
        }),
        queued: true,
      };
    }
    const left = this.roundLeft();
    return {
      text: left ? this.t('match.breakRound', { left }) : this.t('match.breakFree'),
      queued: false,
    };
  });

  protected readonly scores = computed(() =>
    this.teams().map((team) => this.match().teams.find((t) => t.teamId === team.id)!.total),
  );

  /** "Show team reports": every rule with both teams' counts and points. */
  protected readonly reports = computed(() => {
    const match = this.match();
    const lines = this.teams().map(
      (team) =>
        new Map(
          match.teams.find((t) => t.teamId === team.id)!.rules!.map((line) => [line.ruleId, line]),
        ),
    );
    const rows: { rule: string; cells: ReportCell[] }[] = [];
    for (const rule of match.game.rules) {
      const cells = lines.map((byRule) => byRule.get(rule.id)!);
      if (rule.type === 'objective' || rule.type === 'finish') {
        rows.push({ rule: rule.name, cells: cells.map((line) => this.claimCell(rule, line)) });
        if (rule.firstTeamBonus !== null && cells.some((line) => line.isFirst)) {
          rows.push({
            rule: this.t('match.firstTeam', { rule: rule.name }),
            cells: cells.map((line) =>
              line.isFirst
                ? { points: this.i18n.signed(line.bonus), sub: this.t('match.bonus'), kind: '' }
                : { points: '—', sub: '', kind: 'none' },
            ),
          });
        }
      } else {
        rows.push({
          rule: rule.name,
          cells: cells.map((line) => ({
            points: this.i18n.signed(line.points),
            sub: `×${line.reported}`,
            kind: line.points < 0 ? 'negative' : '',
          })),
        });
      }
    }
    return rows;
  });

  // ----- Commands -----

  /** −5 / +5 / +10 / +15 min on the match time. */
  protected changeTime(minutes: number): void {
    const match = this.match();
    const left = this.timeLeft();
    const newLeft = Math.max(0, left + minutes * 60);
    const end = Date.parse(match.endsAt!);
    const params = {
      minutes: Math.abs(minutes),
      left: formatClock(newLeft),
      from: this.i18n.timeOfDay(match.endsAt!),
      to: this.i18n.timeOfDay(new Date(end + (newLeft - left) * 1000)),
    };
    void this.context.confirm(
      {
        title: this.t(minutes > 0 ? 'match.addTimeTitle' : 'match.removeTimeTitle', params),
        detail: this.t('match.timeDetail', params),
        slideLabel: this.t(minutes > 0 ? 'time.addSlide' : 'time.removeSlide', params),
      },
      'POST',
      '/match/time',
      { seconds: minutes * 60 },
    );
  }

  /** −1 / +1 / +5 min on the break in the match. */
  protected adjustBreak(minutes: number): void {
    const pause = this.match().pause!;
    const to = Math.max(this.now(), Date.parse(pause.endAt) + minutes * 60_000);
    const params = {
      minutes: Math.abs(minutes),
      from: this.i18n.timeOfDay(pause.endAt),
      to: this.i18n.timeOfDay(new Date(to)),
    };
    void this.context.confirm(
      {
        title: this.t(minutes > 0 ? 'control.addBreakTitle' : 'control.removeBreakTitle', params),
        detail: this.t('match.breakDetail', params),
        slideLabel: this.t(minutes > 0 ? 'time.addSlide' : 'time.removeSlide', params),
      },
      'POST',
      '/break/adjust',
      { seconds: minutes * 60 },
    );
  }

  protected endBreak(): void {
    void this.context.confirm(
      {
        title: this.t('match.endBreakTitle'),
        detail: this.t('match.endBreakDetail'),
        slideLabel: this.t('match.endBreakSlide'),
      },
      'POST',
      '/break/adjust',
      // The server ends the break now at the latest: the most a change may take off is an hour
      { seconds: -3600 },
    );
  }

  protected startBreak(): void {
    const left = this.roundLeft();
    void this.context.confirm(
      {
        title: this.t('match.breakTitle'),
        detail: left
          ? this.t('match.breakHotSeat', { left, minutes: matchBreakMinutes })
          : this.t('match.breakNow', { minutes: matchBreakMinutes }),
        slideLabel: this.t('match.breakSlide'),
        color: 'var(--yellow)',
        tint: 'rgba(255, 210, 122, 0.16)',
      },
      'POST',
      '/match/break',
      { seconds: matchBreakMinutes * 60 },
    );
  }

  /** "Cancel break": keeps the match going, so no slider. */
  protected cancelBreak(): void {
    void this.context.tap('cancelBreak', 'DELETE', '/match/break');
  }

  protected keepPlaying(): void {
    void this.context.tap('keepPlaying', 'POST', '/match/keep-playing');
  }

  /** "End match" (or the "All teams finished" prompt's): stops the time and opens the certification. */
  protected async end(allFinished: boolean): Promise<void> {
    const left = formatClock(this.timeLeft());
    const ended = await this.context.confirm(
      {
        title: this.t('match.endTitle'),
        detail: this.t(allFinished ? 'match.endDetailFinished' : 'match.endDetail', { left }),
        slideLabel: this.t('match.endSlide'),
        color: 'var(--pink)',
        tint: 'rgba(255, 143, 163, 0.18)',
      },
      'POST',
      '/match/end',
      { reason: allFinished ? 'allFinished' : 'referee' },
    );
    if (ended) void this.router.navigate(['/referee', this.context.event(), 'certify']);
  }

  private claimCell(rule: RuleView, line: RuleScoreView): ReportCell {
    switch (line.claim) {
      case 'approved':
        return {
          points: this.i18n.signed(rule.points),
          // In match time, like the claim card
          sub: this.t('match.done', { time: formatClock(line.claimMatchSeconds!) }),
          kind: '',
        };
      case 'pending':
        return {
          points: this.i18n.signed(rule.points),
          sub: this.t('match.claimed'),
          kind: 'claimed',
        };
      case 'rejected':
        return { points: '0', sub: this.t('match.rejected'), kind: 'negative' };
      default:
        return { points: '—', sub: '', kind: 'none' };
    }
  }

  private t(key: TranslationKey, params?: TranslationParams): string {
    return this.i18n.t(key, params);
  }
}
