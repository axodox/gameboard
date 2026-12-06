import { AgendaItemView, GameView, TeamView } from '../core/api/models';
import { I18n } from '../core/i18n/i18n';
import { DraftItem } from './agenda-draft';

/** How a game is played: "Hot seat · spies · 60 s rounds", "Free play · spies", … */
export function gameMode(
  game: Pick<GameView, 'hotSeatSeconds' | 'spySwapSeconds'>,
  i18n: I18n,
): string {
  const seconds = Math.round(game.hotSeatSeconds);
  if (game.hotSeatSeconds > 0) {
    return i18n.t(game.spySwapSeconds > 0 ? 'mode.hotSeatSpies' : 'mode.hotSeat', { seconds });
  }
  return i18n.t(game.spySwapSeconds > 0 ? 'mode.freePlaySpies' : 'mode.freePlay');
}

/** "Match 2 · Quick race", or "Break". */
export function itemTitle(item: AgendaItemView, i18n: I18n): string {
  return item.game
    ? i18n.t('agenda.match', { number: item.number, game: item.game.name })
    : i18n.t('agenda.break');
}

/** The length of an agenda item: "20 min" for a match, "10 min" for a break. */
export function itemLength(item: AgendaItemView, i18n: I18n): string {
  return minutes(item.game ? item.game.matchSeconds : item.breakSeconds!, i18n);
}

/** "20 min" (rounded up to whole minutes). */
export function minutes(seconds: number, i18n: I18n): string {
  return i18n.t('agenda.minutes', { count: Math.ceil(seconds / 60) });
}

/** The title of an item of an agenda draft: "Match 2 · Quick race", "Match 4 · Quick race (replay)", "Break · 10 min". */
export function draftItemTitle(entry: DraftItem, i18n: I18n): string {
  return entry.game
    ? i18n.t(entry.replayOf ? 'agendaEdit.replayTitle' : 'agenda.match', {
        number: entry.number,
        game: entry.game.name,
      })
    : i18n.t('control.breakTitle', { length: minutes(entry.seconds, i18n) });
}

/**
 * The second line of an item of an agenda draft: the result, what runs now, or how the match is played (`mode`, the
 * words of the phones unless the page has its own).
 */
export function draftItemSub(
  entry: DraftItem,
  teams: readonly TeamView[],
  i18n: I18n,
  mode: typeof gameMode = gameMode,
): string {
  const item = entry.item;
  const result = item?.result;
  if (result) {
    if (result.isAbandoned) return i18n.t('control.status.abandoned');
    const score = teams.map((team) => i18n.number(result.scores[team.id])).join(' : ');
    if (!entry.included) return i18n.t('agendaEdit.excluded', { score });
    if (result.isDraw) return i18n.t('agendaEdit.draw', { score });
    const winner = teams.find((team) => team.id === result.winners[0])!;
    return i18n.t('agendaEdit.won', { team: winner.name, score });
  }
  if (item?.status === 'ended') return i18n.t('control.status.notCertified');
  if (entry.kind === 'break') {
    if (item?.status === 'done') return i18n.t('control.status.done');
    return item?.status === 'running' ? i18n.t('agendaEdit.breakRunning') : '';
  }
  return i18n.t('agendaEdit.matchSub', {
    mode: mode(entry.game!, i18n),
    length: minutes(entry.seconds, i18n),
  });
}
