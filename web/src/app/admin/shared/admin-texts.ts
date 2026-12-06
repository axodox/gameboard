import { GameDocument, parseTimeSpan, TemplateDocument } from '../../core/api/library';
import { GameView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';

/**
 * How a game is played, as the admin pages say it in the agenda and "Add a match" (the words of the game cards):
 * "Hot seat · 60 s · spies", "Free play · spies every 3 min", "Teams play together".
 */
export function adminGameMode(
  game: Pick<GameView, 'hotSeatSeconds' | 'spySwapSeconds'>,
  i18n: I18n,
): string {
  if (game.hotSeatSeconds > 0) {
    const key = game.spySwapSeconds > 0 ? 'admin.mode.hotSeatSpies' : 'admin.mode.hotSeat';
    return i18n.t(key, { seconds: game.hotSeatSeconds });
  }
  return game.spySwapSeconds > 0
    ? i18n.t('admin.mode.freePlaySpies', { minutes: game.spySwapSeconds / 60 })
    : i18n.t('admin.tag.together');
}

/**
 * The tags of a game's card: how it is played ("Hot seat · 60 s", "Spies", "Free play", "Spies every 3 min",
 * "Teams play together"), the match length and the number of rules.
 */
export function gameTags(game: GameDocument, i18n: I18n): string[] {
  const hotSeat = parseTimeSpan(game.hotSeatInterval);
  const spies = parseTimeSpan(game.spySwapInterval);
  const mode =
    hotSeat > 0
      ? [
          i18n.t('admin.tag.hotSeat', { seconds: hotSeat }),
          ...(spies > 0 ? [i18n.t('admin.tag.spies')] : []),
        ]
      : spies > 0
        ? [i18n.t('admin.tag.freePlay'), i18n.t('admin.tag.spiesEvery', { minutes: spies / 60 })]
        : [i18n.t('admin.tag.together')];
  return [
    ...mode,
    i18n.t('agenda.minutes', { count: Math.ceil(parseTimeSpan(game.matchLength) / 60) }),
    i18n.t('admin.tag.rules', { count: game.rules.filter((rule) => rule.isActive).length }),
  ];
}

/** A length of the agenda: "50 min", "2 h", "2 h 15 min". */
export function duration(seconds: number, i18n: I18n): string {
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return i18n.t('agenda.minutes', { count: minutes });
  return minutes % 60 === 0
    ? i18n.t('admin.hours', { hours })
    : i18n.t('admin.hoursMinutes', { hours, minutes: minutes % 60 });
}

/** The length of a template's agenda item, in seconds. */
export function templateItemSeconds(item: TemplateDocument['agenda'][number]): number {
  return parseTimeSpan(item.game ? item.game.matchLength : item.breakDuration!);
}

/** "5 matches · 3 breaks · about 2 h 15 min". */
export function templateSummary(template: TemplateDocument, i18n: I18n): string {
  const matches = template.agenda.filter((item) => item.game).length;
  const seconds = template.agenda.reduce((sum, item) => sum + templateItemSeconds(item), 0);
  return i18n.t('admin.templateSummary', {
    matches: i18n.t('admin.matches', { count: matches }),
    breaks: i18n.t('admin.breaks', { count: template.agenda.length - matches }),
    length: duration(seconds, i18n),
  });
}
