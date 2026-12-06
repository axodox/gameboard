import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AgendaItemView, EventPhase, TeamView } from '../../core/api/models';
import { formatClock } from '../../core/i18n/format';
import { I18n, TranslationParams } from '../../core/i18n/i18n';
import { ClockPipe, TranslatePipe } from '../../core/i18n/pipes';
import { TranslationKey } from '../../core/i18n/translations/en';
import { secondsUntil, serverClock } from '../../core/live/server-clock';
import { gameMode, itemLength, itemTitle, minutes } from '../../shared/event-texts';
import { PhoneLayout } from '../../shared/phone-layout/phone-layout';
import { editAgenda } from '../../shared/agenda-draft';
import { storedAgendaDraft } from '../agenda/stored-agenda-draft';
import { MatchActions, overtimeMinutes, resumeMinutes } from '../match-actions';
import { RefereeContext } from '../referee-context';
import { ScoreLine } from '../score-line';

/** The phases the event control screen is shown in (a running match has the live screen). */
type ControlPhase = Exclude<EventPhase, 'matchRunning' | 'matchPaused'>;

/** The "Up next" card. */
interface UpNext {
  readonly item: AgendaItemView;
  readonly title: string;
  readonly sub: string;
  readonly length: string;
  /** When a match starts at schedule. */
  readonly time: string;
  /** The match can be started from here; otherwise it waits for the certification of the ended match. */
  readonly startable: boolean;
}

/** A row of the agenda overview. */
interface AgendaRow {
  readonly id: string;
  readonly time: string;
  readonly title: string;
  readonly isMatch: boolean;
  readonly status: string;
  readonly statusClass: string;
  /** The winner's color next to a result. */
  readonly dot: string | null;
  readonly past: boolean;
  readonly current: boolean;
}

const startablePhases: readonly EventPhase[] = ['beforeEvent', 'break', 'waitingForMatch'];
const pillClass: Readonly<Record<ControlPhase, string>> = {
  beforeEvent: '',
  matchEnded: 'yellow',
  break: '',
  waitingForMatch: 'yellow',
  allPlayed: 'green',
  finished: 'green',
  revealed: 'green',
};

/**
 * The referee's event control screen, shown whenever no match runs: the card of the event's phase (approving the
 * teams before the event, the ended match with "Certify results", the break with its adjustments, finishing the
 * event and revealing the winner), the next agenda item with "Start now" / "Start at HH:MM", and the agenda.
 */
@Component({
  selector: 'app-referee-control',
  imports: [PhoneLayout, RouterLink, ScoreLine, TranslatePipe, ClockPipe],
  templateUrl: './referee-control.html',
  styleUrls: ['../referee-screen.css', './referee-control.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RefereeControl {
  protected readonly context = inject(RefereeContext);
  protected readonly actions = inject(MatchActions);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly now = serverClock();

  protected readonly overtimeMinutes = overtimeMinutes;
  protected readonly resumeMinutes = resumeMinutes;

  // The screen is only shown in the referee's view, in the phases without a running match
  protected readonly view = computed(() => this.context.referee()!);
  protected readonly phase = computed(() => this.view().phase as ControlPhase);
  protected readonly teams = computed(() => this.view().teams);

  protected readonly heading = computed(() =>
    this.t(`control.heading.${this.phase()}`, { number: this.view().match?.number ?? 0 }),
  );
  protected readonly pill = computed(() => ({
    text: this.t(`control.pill.${this.phase()}`),
    class: pillClass[this.phase()],
  }));

  /** The next match to play. */
  private readonly nextMatch = computed(
    () =>
      this.view().agenda.find(
        (item) => item.kind === 'match' && (item.status === 'next' || item.status === 'upcoming'),
      ) ?? null,
  );
  protected readonly nextNumber = computed(() => this.nextMatch()?.number ?? 0);

  // ----- Before the event -----

  protected readonly teamRows = computed(() =>
    this.teams().map((team) => ({
      team,
      members: team.members.length
        ? this.t('control.members', {
            count: team.members.length,
            names: team.members.map((m) => m.name).join(', '),
          })
        : this.t('control.noMembers'),
      busy: this.context.isBusy(`approve:${team.id}`),
    })),
  );
  protected readonly approvedText = computed(() =>
    this.t('control.approvedCount', {
      approved: this.teams().filter((team) => team.isApproved).length,
      count: this.teams().length,
    }),
  );
  protected readonly teamsNote = computed(() => {
    const keys: Record<string, TranslationKey> = {
      'teams.notEnough': 'control.note.notEnough',
      'teams.notApproved': 'control.note.notApproved',
      'teams.noMembers': 'control.note.noMembers',
    };
    const blocked = this.view().referee!.startBlockedBy;
    return this.t(blocked ? keys[blocked] : 'control.note.ready', { number: this.nextNumber() });
  });

  // ----- The ended match -----

  protected readonly ended = computed(() => {
    const match = this.view().match!;
    const nextIsBreak = this.view().agenda.find((item) => item.status === 'next')?.kind === 'break';
    return {
      match,
      scores: this.scores(match.teams),
      tie: match.isTiePending,
      timedOut: this.actions.timedOut(match),
      note: this.t(nextIsBreak ? 'control.stoppedBreak' : 'control.stopped', {
        time: this.i18n.timeOfDay(match.endedAt!),
      }),
    };
  });

  // ----- The break -----

  protected readonly breakInfo = computed(() => {
    const running = this.view().break!;
    const next = this.nextMatch();
    return {
      left: Math.max(0, secondsUntil(running.endsAt, this.now())),
      text: this.t('control.breakInfo', {
        length: formatClock(running.seconds),
        time: this.i18n.timeOfDay(running.endsAt),
      }),
      note: next
        ? this.t(next.startAtSchedule ? 'control.breakScheduled' : 'control.breakSoon', {
            number: next.number,
          })
        : null,
      /** A break after the last match: the event can be finished without waiting for its end. */
      last: !next,
    };
  });

  // ----- All played, finished, revealed -----

  protected readonly totals = computed(() => {
    const teams = this.teams();
    const sorted = [...teams].sort((a, b) => b.total! - a.total!);
    const tie = sorted[0].total === sorted[1].total;
    return {
      scores: teams.map((team) => team.total!),
      tie,
      color: tie ? 'var(--yellow)' : sorted[0].color,
      text: tie
        ? this.t('control.tie')
        : this.t('control.wins', {
            team: sorted[0].name,
            margin: this.i18n.number(sorted[0].total! - sorted[1].total!),
          }),
    };
  });

  // ----- Up next -----

  protected readonly upNext = computed<UpNext | null>(() => {
    const phase = this.phase();
    if (startablePhases.includes(phase)) {
      const item = this.nextMatch();
      if (!item) return null;
      const mode = gameMode(item.game!, this.i18n);
      return {
        item,
        title: itemTitle(item, this.i18n),
        sub:
          phase === 'break'
            ? this.t('control.endsBreak', { mode })
            : this.t('control.scheduledAt', { mode, time: this.startTime(item) }),
        length: minutes(item.game!.matchSeconds, this.i18n),
        time: this.startTime(item),
        startable: true,
      };
    }
    const item = this.view().agenda.find((i) => i.status === 'next');
    if (phase !== 'matchEnded' || !item) return null;
    return {
      item,
      title: itemTitle(item, this.i18n),
      sub: item.game
        ? gameMode(item.game, this.i18n)
        : this.t('control.nextBreak', { time: this.i18n.timeOfDay(item.end) }),
      length: itemLength(item, this.i18n),
      time: this.startTime(item),
      startable: false,
    };
  });
  protected readonly startBlocked = computed(() => !!this.view().referee!.startBlockedBy);
  protected readonly scheduleText = computed(() => {
    const item = this.upNext()!.item;
    return item.scheduledStart
      ? this.t('control.startsAuto', {
          time: this.i18n.timeOfDay(item.scheduledStart),
          left: formatClock(secondsUntil(item.scheduledStart, this.now())),
        })
      : this.t('control.startsAutoAt', { time: this.startTime(item) });
  });

  // ----- Agenda -----

  protected readonly agendaRows = computed(() =>
    this.view().agenda.map((item) => this.agendaRow(item)),
  );
  protected readonly canEditAgenda = computed(
    () => this.phase() !== 'finished' && this.phase() !== 'revealed' && !this.view().archivedAt,
  );
  private readonly agendaDraft = storedAgendaDraft(this.context.event);
  /** The agenda editor's draft on this phone has changes to save (so they are not taken for saved ones). */
  protected readonly unsavedAgenda = computed(
    () =>
      this.canEditAgenda() &&
      editAgenda(this.view().agenda, this.agendaDraft.value()).changes.length > 0,
  );

  // ----- Commands -----

  /** The "Approve" toggle: a tap, as it changes nothing until the first match starts. */
  protected toggleApproval(team: TeamView): void {
    void this.context.tap(`approve:${team.id}`, 'PUT', `/teams/${team.id}/approval`, {
      approved: !team.isApproved,
    });
  }

  protected removeTeam(team: TeamView): void {
    void this.context.confirm(
      {
        title: this.t('control.removeTitle', { team: team.name }),
        detail: this.t('control.removeDetail', { count: team.members.length }),
        slideLabel: this.t('control.removeSlide'),
        color: 'var(--pink)',
        tint: 'rgba(255, 143, 163, 0.18)',
      },
      'DELETE',
      `/teams/${team.id}`,
    );
  }

  /** −1 / +1 / +5 min on the running break. */
  protected adjustBreak(minutes: number): void {
    const running = this.view().break!;
    const next = this.nextMatch();
    const to = Math.max(this.now(), Date.parse(running.endsAt) + minutes * 60_000);
    const params = {
      minutes: Math.abs(minutes),
      from: this.i18n.timeOfDay(running.endsAt),
      to: this.i18n.timeOfDay(new Date(to)),
      number: next?.number ?? 0,
    };
    void this.context.confirm(
      {
        title: this.t(minutes > 0 ? 'control.addBreakTitle' : 'control.removeBreakTitle', params),
        detail: this.t(
          next?.startAtSchedule ? 'control.breakDetailScheduled' : 'control.breakDetail',
          params,
        ),
        slideLabel: this.t(minutes > 0 ? 'time.addSlide' : 'time.removeSlide', params),
      },
      'POST',
      '/break/adjust',
      { seconds: minutes * 60 },
    );
  }

  protected startNow(): void {
    const number = this.nextNumber();
    const detail: Record<string, () => string> = {
      beforeEvent: () => this.t('control.startFirst'),
      break: () => this.t('control.startInBreak', { left: formatClock(this.breakInfo().left) }),
      waitingForMatch: () => this.t('control.startSoon'),
    };
    void this.context.confirm(
      {
        title: this.t('control.startTitle', { number }),
        detail: detail[this.phase()](),
        slideLabel: this.t('control.startSlide', { number }),
        color: 'var(--green)',
        tint: 'rgba(54, 211, 153, 0.18)',
      },
      'POST',
      '/match/start',
    );
  }

  protected startAtSchedule(): void {
    const item = this.nextMatch()!;
    const number = item.number;
    const passed = Date.parse(item.start) <= this.now();
    void this.context.confirm(
      {
        title: this.t('control.scheduleTitle', { number, time: this.startTime(item) }),
        detail: this.t(passed ? 'control.schedulePast' : 'control.scheduleDetail'),
        slideLabel: this.t('control.scheduleSlide', { number }),
        color: 'var(--green)',
        tint: 'rgba(54, 211, 153, 0.18)',
      },
      'PUT',
      '/match/start-at-schedule',
      { on: true },
    );
  }

  /** "Cancel schedule": keeps the game as it is, so no slider. */
  protected cancelSchedule(): void {
    void this.context.tap('schedule', 'PUT', '/match/start-at-schedule', { on: false });
  }

  protected finish(): void {
    void this.context.confirm(
      {
        title: this.t('control.finishTitle'),
        detail: this.t('control.finishDetail'),
        slideLabel: this.t('control.finishSlide'),
      },
      'POST',
      '/finish',
    );
  }

  protected reveal(): void {
    void this.context.confirm(
      {
        title: this.t('control.revealTitle'),
        detail: this.t('control.revealDetail'),
        slideLabel: this.t('control.revealSlide'),
        color: this.totals().tie ? undefined : this.totals().color,
      },
      'POST',
      '/reveal',
    );
  }

  /** "Sign out": the phone forgets the session (another phone or this one signs in again with the PIN). */
  protected signOut(): void {
    this.context.signOut();
    void this.router.navigate(['/referee', this.context.event(), 'sign-in']);
  }

  private agendaRow(item: AgendaItemView): AgendaRow {
    const isMatch = item.kind === 'match';
    const length = itemLength(item, this.i18n);
    let status: string;
    let statusClass = '';
    let dot: string | null = null;
    switch (item.status) {
      case 'done':
        if (isMatch) {
          const result = item.result!;
          status = this.teams()
            .map((team) => this.i18n.number(result.scores[team.id]))
            .join(' : ');
          dot = result.winners.length === 1 ? this.colorOf(result.winners[0]) : null;
          statusClass = 'result';
        } else {
          status = this.t('control.status.done');
        }
        break;
      case 'abandoned':
        status = this.t('control.status.abandoned');
        break;
      case 'excluded':
        // Only played matches are excluded (they have a result); a replayed abandoned one stays "Abandoned"
        status = this.t(
          item.result!.isAbandoned ? 'control.status.abandoned' : 'control.status.excluded',
        );
        break;
      case 'ended':
        status = this.t('control.status.notCertified');
        statusClass = 'yellow';
        break;
      case 'running':
        status = this.t('control.status.now');
        statusClass = 'now';
        break;
      case 'next':
        status = this.t('control.status.next');
        statusClass = 'green';
        break;
      default:
        status = length;
    }
    return {
      id: item.id,
      time: this.i18n.timeOfDay(item.start),
      title: isMatch ? itemTitle(item, this.i18n) : this.t('control.breakTitle', { length }),
      isMatch,
      status,
      statusClass,
      dot,
      past: ['done', 'abandoned', 'excluded'].includes(item.status),
      current: ['running', 'ended', 'next'].includes(item.status),
    };
  }

  /** The time a match starts at schedule: when the break before it ends, else its estimated start. */
  private startTime(item: AgendaItemView): string {
    return this.i18n.timeOfDay(item.scheduledStart ?? item.start);
  }

  private scores(teams: readonly { teamId: string; total: number }[]): number[] {
    return this.teams().map((team) => teams.find((t) => t.teamId === team.id)!.total);
  }

  private colorOf(teamId: string): string {
    // Matches are played once registration closed, so their teams are still in the event
    return this.teams().find((team) => team.id === teamId)!.color;
  }

  private t(key: TranslationKey, params?: TranslationParams): string {
    return this.i18n.t(key, params);
  }
}
