import { EventSummary, TeamSummary } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TranslationKey } from '../../core/i18n/translations/en';

/** The color of an event's status chip. */
export type StatusTone = 'yellow' | 'green' | 'neutral' | 'pink';

/** What the card of an event on the games and events page shows. */
export interface EventCard {
  readonly status: string;
  readonly tone: StatusTone;
  /** A match started and the event is not finished: it cannot be removed or archived. */
  readonly running: boolean;
  /** When it was planned, started or played. */
  readonly when: string;
  /** The event totals of the two teams with a note ("so far", "Team Blue won"), once it started. */
  readonly score: { readonly teams: readonly TeamSummary[]; readonly note: string } | null;
  /** The text of the link to its big screen. */
  readonly open: TranslationKey;
}

/** The card of `event`. */
export function eventCard(event: EventSummary, i18n: I18n): EventCard {
  const running = event.startedAt !== null && event.finishedAt === null;
  return {
    ...status(event, i18n),
    running,
    when: when(event, i18n),
    score: score(event, i18n),
    open:
      event.phase === 'beforeEvent'
        ? 'admin.openWelcome'
        : event.finishedAt
          ? 'admin.openResults'
          : 'admin.openScoreboard',
  };
}

function status(event: EventSummary, i18n: I18n): { status: string; tone: StatusTone } {
  if (!event.isActive) return { status: i18n.t('admin.status.removed'), tone: 'pink' };
  const [key, tone]: [TranslationKey, StatusTone] =
    event.finishedAt !== null
      ? ['admin.status.finished', 'neutral']
      : event.phase === 'beforeEvent'
        ? ['admin.status.waiting', 'yellow']
        : event.phase === 'break' || event.phase === 'waitingForMatch'
          ? ['admin.status.break', 'green']
          : event.phase === 'allPlayed'
            ? ['admin.status.allPlayed', 'green']
            : ['admin.status.match', 'green'];
  const text = i18n.t(key, { number: event.currentMatch ?? 0, count: event.agendaMatches });
  return {
    status: event.archivedAt ? i18n.t('admin.status.archived', { status: text }) : text,
    tone,
  };
}

function when(event: EventSummary, i18n: I18n): string {
  const text = !event.startedAt
    ? i18n.t('admin.when.planned', {
        date: i18n.date(event.plannedStart),
        time: i18n.timeOfDay(event.plannedStart),
      })
    : event.finishedAt
      ? i18n.t('admin.when.finished', {
          date: i18n.date(event.startedAt),
          start: i18n.timeOfDay(event.startedAt),
          end: i18n.timeOfDay(event.finishedAt),
        })
      : i18n.t('admin.when.started', {
          date: i18n.date(event.startedAt),
          time: i18n.timeOfDay(event.startedAt),
        });
  return event.archivedAt ? i18n.t('admin.when.photosDeleted', { when: text }) : text;
}

function score(event: EventSummary, i18n: I18n): EventCard['score'] {
  const teams = event.teams.slice(0, 2);
  // Before the start there is nothing to show; between the finish and the reveal only the admin session sees totals
  if (!event.startedAt || teams.length < 2 || teams.some((team) => team.total === null))
    return null;
  const best = Math.max(...teams.map((team) => team.total!));
  const winners = teams.filter((team) => team.total === best);
  const note = !event.finishedAt
    ? i18n.t('admin.score.soFar')
    : !event.winnerRevealedAt
      ? i18n.t('admin.score.hidden')
      : winners.length > 1
        ? i18n.t('admin.score.tie')
        : i18n.t('admin.score.won', { team: winners[0].name });
  return { teams, note };
}
