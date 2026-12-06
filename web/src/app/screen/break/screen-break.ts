import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { AgendaItemView, EventView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { formatClock } from '../../core/i18n/format';
import { NumberPipe, TranslatePipe } from '../../core/i18n/pipes';
import { secondsUntil, serverClock } from '../../core/live/server-clock';
import { itemTitle, minutes } from '../../shared/event-texts';
import { AutoScroll } from '../auto-scroll';
import { isObjective } from '../breakdown';
import { matchCount, nextMatch, sides, winnerOf } from '../screen-state';

/** A rule of the next match, as the teams should know it before they play. */
interface ScoringLine {
  readonly key: string;
  readonly label: string;
  readonly points: string;
  readonly negative: boolean;
}

/** A played (or coming) match of the standings. */
interface StandingLine {
  readonly id: string;
  readonly label: string;
  readonly scores: [string, string];
  /** Which side won it (bold in the team color), null for a draw or no result. */
  readonly winner: 0 | 1 | null;
  readonly played: boolean;
}

/** An item of the agenda strip at the bottom. */
interface Pill {
  readonly id: string;
  readonly label: string;
  readonly state: 'done' | 'abandoned' | 'now' | 'coming';
}

const dash = '—';

/**
 * The big screen between matches and during a break in a match: the break countdown (or "Starting soon" once the
 * break is over and the referee has not started the next match yet, or "Final results" after a break which ended the
 * agenda), the next match with its game mode and scoring (or the paused match with its time left), the event
 * standings match by match, and the agenda.
 */
@Component({
  selector: 'app-screen-break',
  imports: [AutoScroll, TranslatePipe, NumberPipe],
  templateUrl: './screen-break.html',
  styleUrl: './screen-break.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScreenBreak {
  readonly view = input.required<EventView>();

  private readonly i18n = inject(I18n);
  private readonly now = serverClock();

  /**
   * A break in the match, the agenda break, the break is over and the next match waits for the referee, or the
   * break after the last match is over and the final results wait for the referee.
   */
  protected readonly kind = computed(() => {
    switch (this.view().phase) {
      case 'matchPaused':
        return 'paused';
      case 'waitingForMatch':
        return 'soon';
      case 'allPlayed':
        return 'results';
      default:
        return 'break';
    }
  });
  protected readonly teams = computed(() => sides(this.view()));
  private readonly total = computed(() => matchCount(this.view()));

  /** The match the screen is about: the paused one, or the next one to play (none after the last break). */
  protected readonly item = computed<AgendaItemView | null>(() => {
    const view = this.view();
    return this.kind() === 'paused'
      ? view.agenda.find((item) => item.id === view.match!.itemId)!
      : nextMatch(view);
  });
  protected readonly title = computed(() => itemTitle(this.item()!, this.i18n));

  protected readonly heading = computed(() => {
    const item = this.item();
    const t = this.i18n.t.bind(this.i18n);
    if (this.kind() === 'paused') {
      const number = item!.number;
      return {
        left: t('screen.paused', { number }),
        right: t('screen.pausedBy', { number, total: this.total() }),
      };
    }
    if (!item) {
      return { left: t(this.kind() === 'results' ? 'screen.finalResults' : 'screen.break'), right: '' };
    }
    const params = { number: item.number, total: this.total() };
    return {
      left: t('screen.break'),
      right:
        this.kind() === 'soon' && this.afterBreak(item)
          ? t('screen.breakUp', params)
          : t('screen.nextOf', params),
    };
  });

  /** The countdown of the break, null once it is over ("Starting soon"). */
  private readonly left = computed(() => {
    const view = this.view();
    switch (this.kind()) {
      case 'paused':
        return Math.max(0, secondsUntil(view.match!.pause!.endAt, this.now()));
      case 'break':
        return Math.max(0, secondsUntil(view.break!.endsAt, this.now()));
      default:
        return null;
    }
  });

  protected readonly center = computed(() => {
    const view = this.view();
    const left = this.left();
    const item = this.item();
    const t = this.i18n.t.bind(this.i18n);
    switch (this.kind()) {
      case 'paused': {
        const pause = view.match!.pause!;
        return {
          label: t('screen.shortBreak'),
          big: formatClock(left!),
          soon: false,
          progress: 1 - left! / pause.seconds,
          text: t('screen.continues', {
            number: item!.number,
            time: formatClock(view.match!.timeLeftSeconds),
          }),
        };
      }
      case 'break':
        return {
          label: t('screen.break'),
          big: formatClock(left!),
          soon: false,
          progress: 1 - left! / view.break!.seconds,
          text: !item
            ? t('screen.resultsNext')
            : item.scheduledStart
              ? t('screen.startsAt', {
                  number: item.number,
                  time: this.i18n.timeOfDay(item.scheduledStart),
                })
              : t('screen.refereeStarts', { number: item.number }),
        };
      case 'results':
        return {
          label: t('screen.upNext'),
          big: t('screen.finalResults'),
          soon: true,
          progress: 1,
          text: t('screen.resultsSoon'),
        };
      default:
        return {
          label: t('screen.getReady'),
          big: t('screen.startingSoon'),
          soon: true,
          progress: 1,
          text: t('screen.takePlaces', { number: item!.number }),
        };
    }
  });

  /** The chips of the match: its length (the time left of a paused match), how it is played, spies. */
  protected readonly chips = computed(() => {
    const game = this.item()!.game!;
    const length =
      this.kind() === 'paused'
        ? this.i18n.t('screen.left', { time: formatClock(this.view().match!.timeLeftSeconds) })
        : minutes(game.matchSeconds, this.i18n);
    const mode =
      game.hotSeatSeconds > 0
        ? this.i18n.t('mode.hotSeat', { seconds: Math.round(game.hotSeatSeconds) })
        : this.i18n.t(game.spySwapSeconds > 0 ? 'mode.freePlay' : 'mode.together');
    return game.spySwapSeconds > 0 ? [length, mode, this.i18n.t('screen.spies')] : [length, mode];
  });

  /** Teams can still change the hot seat order before a hot seat match starts. */
  protected readonly orderHint = computed(
    () => this.kind() !== 'paused' && this.item()!.game!.hotSeatSeconds > 0,
  );

  protected readonly scoring = computed<ScoringLine[]>(() => {
    const lines: ScoringLine[] = [];
    const signed = (points: number) => this.i18n.signed(points);
    for (const rule of this.item()!.game!.rules) {
      if (isObjective(rule)) {
        lines.push({
          key: rule.id,
          label: rule.name,
          points: signed(rule.points),
          negative: false,
        });
        if (rule.firstTeamBonus !== null) {
          lines.push({
            key: `${rule.id}-first`,
            label: this.i18n.t('screen.firstTeam', { rule: rule.name }),
            points: this.i18n.t('screen.bonusPoints', { points: signed(rule.firstTeamBonus) }),
            negative: false,
          });
        }
      } else {
        const each = this.i18n.t('screen.each', { points: signed(rule.points) });
        lines.push({
          key: rule.id,
          label: rule.name,
          points:
            rule.limit === null
              ? each
              : `${each} · ${this.i18n.t('screen.max', { count: rule.limit })}`,
          negative: rule.type === 'negative',
        });
      }
    }
    return lines;
  });

  /** The scores of the paused match so far, by team (null when no match is paused). */
  private readonly live = computed(() => {
    const match = this.view().match;
    return this.kind() === 'paused'
      ? this.teams().map((team) => match!.teams.find((line) => line.teamId === team.id)!)
      : null;
  });

  /** The event totals: with every certified match, and the paused match's score so far. */
  protected readonly totals = computed(() => {
    const live = this.live();
    return this.teams().map((team, index) =>
      live ? live[index].before + live[index].total : team.total!,
    );
  });
  /** The shares of the totals bar (negative totals count as zero, nothing yet as equal halves). */
  protected readonly shares = computed(() => {
    const [a, b] = this.totals().map((total) => Math.max(0, total));
    return a + b === 0 ? [1, 1] : [a, b];
  });

  protected readonly standings = computed<StandingLine[]>(() => {
    const [left, right] = this.teams();
    const view = this.view();
    const live = this.live();
    return view.agenda
      .filter((item) => item.kind === 'match')
      .map((item) => {
        // The paused match has no result yet: its score so far, with no winner
        if (live && item.id === view.match!.itemId) {
          return {
            id: item.id,
            label: this.i18n.t('screen.matchSoFar', { number: item.number }),
            scores: [this.i18n.number(live[0].total), this.i18n.number(live[1].total)],
            winner: null,
            played: true,
          };
        }
        const result = item.result;
        const counts = item.isActive && result !== null && !result.isAbandoned;
        const label = !item.isActive
          ? this.i18n.t('screen.matchExcluded', { number: item.number })
          : result?.isAbandoned
            ? this.i18n.t('screen.matchAbandoned', { number: item.number })
            : this.i18n.t('screen.match', { number: item.number });
        if (!counts)
          return { id: item.id, label, scores: [dash, dash], winner: null, played: false };
        const a = result.scores[left.id];
        const b = result.scores[right.id];
        return {
          id: item.id,
          label,
          scores: [this.i18n.number(a), this.i18n.number(b)],
          winner: winnerOf(a, b),
          played: true,
        };
      });
  });

  protected readonly pills = computed<Pill[]>(() => {
    const kind = this.kind();
    const next = this.item();
    const key =
      kind === 'paused'
        ? 'screen.pill.paused'
        : kind === 'soon'
          ? 'screen.pill.next'
          : 'screen.pill.now';
    return this.view()
      .agenda.filter((item) => item.isActive)
      .map((item): Pill => {
        if (item.status === 'abandoned') {
          const label = this.i18n.t('screen.matchAbandoned', { number: item.number });
          return { id: item.id, label, state: 'abandoned' };
        }
        const title = item.game
          ? this.i18n.t('screen.match', { number: item.number })
          : this.i18n.t('screen.break');
        const now = kind === 'soon' ? item.id === next!.id : item.status === 'running';
        return {
          id: item.id,
          label: now ? this.i18n.t(key, { item: title }) : title,
          state: now ? 'now' : item.status === 'done' ? 'done' : 'coming',
        };
      });
  });

  /** Whether a break came right before the match (it ended: "Break time is up"). */
  private afterBreak(match: AgendaItemView): boolean {
    const agenda = this.view().agenda.filter((item) => item.isActive);
    return agenda[agenda.indexOf(match) - 1]?.kind === 'break';
  }
}
