import { AgendaItemView, GameView } from '../core/api/models';
import { I18n } from '../core/i18n/i18n';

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
