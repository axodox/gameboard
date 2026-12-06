import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AgendaItemView, TeamView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { ClockPipe, NumberPipe, SignedPipe, TimeOfDayPipe, TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { secondsUntil, serverClock } from '../../core/live/server-clock';
import { Avatar } from '../../shared/avatar/avatar';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { TeamContext } from '../team-context';
import { gameMode, itemTitle, minutes } from '../../shared/event-texts';

/** The main card of the waiting screen. */
interface Hero {
  readonly label: string;
  readonly title: string;
  readonly text: string;
  /** A countdown (break, scheduled start), in seconds. */
  readonly countdown?: number;
  /** The final score, "3,040 : 3,140". */
  readonly result?: string;
  readonly status?: { readonly text: TranslationKey; readonly kind: 'ok' | 'wait' };
  /** The card's border and label color. */
  readonly accent?: string;
  readonly labelColor?: string;
}

/** The scores of the two teams, with the played matches below. */
interface Standing {
  readonly label: string;
  readonly ours: string;
  readonly theirs: string;
  readonly note: string;
}

/**
 * The team phone outside a match: what the event waits for (the referee before the event, the end of a break, the
 * certification of the match, the reveal of the winner), what comes next with the hot seat order, the team's locked
 * report after a match, and the event score. It switches to scoring on its own when the referee starts a match.
 */
@Component({
  selector: 'app-team-waiting',
  imports: [
    PhoneLayout,
    RouterLink,
    Avatar,
    TranslatePipe,
    NumberPipe,
    SignedPipe,
    ClockPipe,
    TimeOfDayPipe,
  ],
  host: { '[style.--accent]': 'team().color' },
  templateUrl: './team-waiting.html',
  styleUrl: './team-waiting.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamWaiting {
  protected readonly context = inject(TeamContext);
  private readonly i18n = inject(I18n);
  private readonly now = serverClock();

  // The screen is only shown in the team's view
  protected readonly view = computed(() => this.context.view()!);
  protected readonly team = computed(() => this.context.team()!);
  protected readonly rival = computed<TeamView | null>(() => this.context.others()[0] ?? null);
  private readonly phase = computed(() => this.view().phase);
  protected readonly canEdit = computed(
    () => this.phase() !== 'finished' && this.phase() !== 'revealed' && !this.view().archivedAt,
  );

  /** The next match to play. */
  protected readonly next = computed(
    () =>
      this.view().agenda.find(
        (item) => item.kind === 'match' && (item.status === 'next' || item.status === 'upcoming'),
      ) ?? null,
  );
  protected readonly showNext = computed(
    () => ['beforeEvent', 'break', 'waitingForMatch'].includes(this.phase()) && this.next() !== null,
  );
  protected readonly nextInfo = computed(() => {
    const item = this.next()!;
    return {
      time: item.scheduledStart ?? item.start,
      title: itemTitle(item, this.i18n),
      mode: gameMode(item.game!, this.i18n),
      length: minutes(item.game!.matchSeconds, this.i18n),
      hotSeat: item.game!.hotSeatSeconds > 0,
    };
  });
  /** The members in hot seat order, with who plays and who spies first in the next match. */
  protected readonly order = computed(() => {
    const game = this.next()!.game!;
    const active = this.team().members.filter((m) => m.isActive);
    const spy = game.spySwapSeconds > 0 && active.length > 1 ? active.at(-1)!.id : null;
    const player = game.hotSeatSeconds > 0 ? active.find((m) => m.id !== spy)?.id : undefined;
    return this.team().members.map((member) => ({
      member,
      position: member.isActive ? String(active.indexOf(member) + 1) : '–',
      note: !member.isActive
        ? this.i18n.t('waiting.switchedOff')
        : member.id === player
          ? this.i18n.t('waiting.firstPlayer')
          : member.id === spy
            ? this.i18n.t('waiting.firstSpy')
            : '',
    }));
  });

  protected readonly hero = computed<Hero>(() => {
    const view = this.view();
    const t = (key: TranslationKey, params?: Record<string, string | number>) => this.i18n.t(key, params);
    const next = this.next();
    switch (view.phase) {
      case 'beforeEvent':
        return {
          label: view.name,
          title: t('waiting.referee'),
          text: t('waiting.beforeText', { number: next?.number ?? 1 }),
          status: this.team().isApproved
            ? { text: 'waiting.approved', kind: 'ok' }
            : { text: 'waiting.notApproved', kind: 'wait' },
        };
      case 'break':
        // A start time only when the referee set the match to start at schedule: otherwise it waits for the referee
        return {
          label: t('waiting.break'),
          labelColor: 'var(--yellow)',
          title: !next
            ? t('waiting.breakTitle')
            : next.scheduledStart
              ? t('waiting.startsAt', { number: next.number, time: this.i18n.timeOfDay(next.scheduledStart) })
              : t('waiting.afterBreak', { number: next.number }),
          countdown: Math.max(0, secondsUntil(view.break!.endsAt, this.now())),
          // A break after the last match: no match is coming, the referee finishes the event
          text: t(next ? 'waiting.breakText' : 'waiting.allPlayedText'),
        };
      case 'waitingForMatch': {
        // A match is waiting to start (else all matches are played)
        const scheduled = next!.scheduledStart;
        return {
          label: t('waiting.soon'),
          labelColor: 'var(--yellow)',
          title: scheduled
            ? t('waiting.startsAt', { number: next!.number, time: this.i18n.timeOfDay(scheduled) })
            : t('waiting.startsSoon', { number: next!.number }),
          countdown: scheduled ? Math.max(0, secondsUntil(scheduled, this.now())) : undefined,
          text: t('waiting.soonText'),
        };
      }
      case 'matchEnded': {
        const match = view.match!;
        return {
          label: t('waiting.ended', { number: match.number, time: this.i18n.timeOfDay(match.endedAt!) }),
          title: t('waiting.certify'),
          text: t(match.isTiePending ? 'waiting.tieText' : 'waiting.endedText'),
          status: { text: match.isTiePending ? 'waiting.tie' : 'waiting.notCertified', kind: 'wait' },
          accent: 'rgba(255, 210, 122, 0.4)',
        };
      }
      case 'allPlayed':
        return { label: t('waiting.allPlayed'), title: t('waiting.referee'), text: t('waiting.allPlayedText') };
      case 'finished':
        return { label: t('waiting.allPlayed'), title: t('waiting.winnerIs'), text: t('waiting.finishedText') };
      default:
        return this.revealed();
    }
  });

  /** The team's report of the match which ended, locked until the referee certifies it. */
  protected readonly report = computed(() => {
    if (this.phase() !== 'matchEnded') return null;
    const match = this.view().match!;
    const mine = match.teams.find((t) => t.teamId === this.team().id)!;
    const lines = new Map(mine.rules!.map((line) => [line.ruleId, line]));
    const rows: { label: string; count: string; points: number }[] = [];
    for (const rule of match.game.rules) {
      const line = lines.get(rule.id)!;
      if (rule.type === 'objective' || rule.type === 'finish') {
        const claim = line.claim;
        const count = claim ? this.i18n.t(`waiting.claim.${claim}`) : '–';
        rows.push({ label: rule.name, count, points: line.points - line.bonus });
        if (line.bonus > 0) {
          rows.push({
            label: this.i18n.t('waiting.firstTeam', { rule: rule.name }),
            count: this.i18n.t('waiting.bonus'),
            points: line.bonus,
          });
        }
      } else {
        rows.push({ label: rule.name, count: `×${line.reported}`, points: line.points });
      }
    }
    return { rows, total: mine.total };
  });

  protected readonly standing = computed<Standing | null>(() => {
    const view = this.view();
    // Once a match started, the event has two teams (or more): the rival is the first other one
    const rival = this.rival()!;
    const team = this.team();
    const number = (value: number) => this.i18n.number(value);
    const totals = (label: string, note: string): Standing => ({
      label,
      ours: number(team.total!),
      theirs: number(rival.total!),
      note,
    });
    switch (view.phase) {
      case 'break':
      case 'waitingForMatch':
      case 'allPlayed':
        return totals(this.i18n.t('waiting.eventScore'), this.i18n.t('waiting.certifiedOnly'));
      case 'matchEnded': {
        const match = view.match!;
        const before = (id: string) => match.teams.find((t) => t.teamId === id)!.before;
        return {
          label: this.i18n.t('waiting.scoreBefore', { number: match.number }),
          ours: number(before(team.id)),
          theirs: number(before(rival.id)),
          note: this.i18n.t('waiting.addedAfter', { number: match.number }),
        };
      }
      case 'finished':
        return {
          label: this.i18n.t('waiting.matchesWon'),
          ours: number(team.matchesWon),
          theirs: number(rival.matchesWon),
          note: this.i18n.t('waiting.wonByTotal'),
        };
      case 'revealed':
        return totals(
          this.i18n.t('waiting.finalScore'),
          this.i18n.t('waiting.matchesWonNote', {
            ours: team.name,
            oursWon: team.matchesWon,
            theirs: rival.name,
            theirsWon: rival.matchesWon,
          }),
        );
      default:
        return null;
    }
  });

  /** The played matches: "Match 1 · Quick race", "755 : 720", in the winner's color. */
  protected readonly played = computed(() => {
    const team = this.team();
    const rival = this.rival()!;
    const colors = new Map(this.view().teams.map((t) => [t.id, t.color]));
    return this.view()
      .agenda.filter((item): item is AgendaItemView & { result: NonNullable<AgendaItemView['result']> } => !!item.result)
      .map((item) => {
        const result = item.result;
        const winner = result.winners.length === 1 ? colors.get(result.winners[0]) : undefined;
        // An abandoned match counts for nobody: its scores are not shown, as on the big screen
        const score = result.isAbandoned
          ? '— : —'
          : `${this.i18n.number(result.scores[team.id])} : ${this.i18n.number(result.scores[rival.id])}`;
        const note = result.isAbandoned
          ? this.i18n.t('waiting.abandoned')
          : !item.isActive
            ? this.i18n.t('waiting.excluded')
            : null;
        return { id: item.id, title: itemTitle(item, this.i18n), score, note, color: winner ?? 'var(--line)' };
      });
  });

  private revealed(): Hero {
    const view = this.view();
    const team = this.team();
    const rival = this.rival()!;
    const winners = view.winners!;
    const names = new Map(view.teams.map((t) => [t.id, t]));
    const result = `${this.i18n.number(team.total!)} : ${this.i18n.number(rival.total!)}`;
    const played = view.agenda.filter((item) => item.result && item.isActive && !item.result.isAbandoned).length;
    const won = { name: team.name, won: team.matchesWon, played };
    if (winners.length > 1) {
      return {
        label: this.i18n.t('waiting.eventFinished'),
        title: this.i18n.t('waiting.tieWin'),
        result,
        text: this.i18n.t('waiting.tieWinText'),
        accent: team.color,
      };
    }
    const winner = names.get(winners[0])!;
    // The team which lost hears by how much it missed the title
    const margin = winner.total! - team.total!;
    return {
      label: this.i18n.t('waiting.eventFinished'),
      title: this.i18n.t('waiting.wins', { team: winner.name }),
      result,
      text:
        winner.id === team.id
          ? this.i18n.t('waiting.weWon', won)
          : this.i18n.t('waiting.weLost', { ...won, count: margin, margin: this.i18n.number(margin) }),
      accent: winner.color,
    };
  }
}
