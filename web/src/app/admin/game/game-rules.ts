import { GameDocument, RuleDocument } from '../../core/api/library';
import { RuleType } from '../../core/api/models';
import { TranslationKey } from '../../core/i18n/translations/en';
import { newId } from '../../core/ids';

/** The longest name (`Guard.MaxNameLength` on the server). */
export const maxNameLength = 40;

/** The ranges and steps of the game editor's − / + buttons. */
export const limits = {
  matchMinutes: { min: 5, max: 180, step: 5 },
  roundSeconds: { min: 15, max: 600, step: 15 },
  spyMinutes: { min: 1, max: 30, step: 1 },
  points: { min: 1, max: 100_000, step: 5 },
  bonus: { min: 0, max: 100_000, step: 25 },
  limit: { min: 0, max: 999, step: 1 },
  streakCount: { min: 2, max: 99 },
  streakWindow: { min: 1, max: 3600 },
} as const;

/** The round length a game gets when hot seat is switched on, and the swap interval of spies, in seconds. */
export const defaultRoundSeconds = 60;
export const defaultSpySeconds = 180;

/** The rule types in the order of the editor. */
export const ruleTypes: readonly RuleType[] = [
  'objective',
  'finish',
  'positive',
  'negative',
  'streak',
];

/** A new game of the library: 20 minute matches, everyone plays at once, no rules yet. */
export function newGame(): GameDocument {
  return {
    id: newId(),
    isActive: true,
    name: '',
    description: '',
    icon: 'mountain',
    matchLength: '00:20:00',
    hotSeatInterval: '00:00:00',
    spySwapInterval: '00:00:00',
    rules: [],
  };
}

/** A new rule: a positive action of 10 points, counted per member. */
export function newRule(): RuleDocument {
  return {
    id: newId(),
    isActive: true,
    name: '',
    description: '',
    icon: '',
    type: 'positive',
    points: 10,
    isPerMember: true,
    firstTeamBonus: null,
    limit: null,
    streak: null,
  };
}

/** Objectives are claimed once and approved by the referee; the other rules are counted. */
export function isClaimed(type: RuleType): boolean {
  return type === 'objective' || type === 'finish';
}

/**
 * `rule` as another type: negative actions keep negative points and the others positive ones, and the settings of
 * the old type which the new one cannot have go (the first team bonus of objectives, the limit and the per member
 * flag of actions, the definition of streaks; a new streak counts the game's first positive action).
 */
export function withType(rule: RuleDocument, type: RuleType, game: GameDocument): RuleDocument {
  const size = Math.abs(rule.points);
  const action = type === 'positive' || type === 'negative';
  const base = game.rules.find((r) => r.type === 'positive' && r.isActive && r.id !== rule.id);
  return {
    ...rule,
    type,
    points: type === 'negative' ? -size : size,
    firstTeamBonus: isClaimed(type) ? rule.firstTeamBonus : null,
    limit: action ? rule.limit : null,
    isPerMember: action && rule.isPerMember,
    streak:
      type === 'streak'
        ? (rule.streak ?? { baseRuleId: base?.id ?? '', count: 5, windowSeconds: 10 })
        : null,
  };
}

/** What keeps a game from being saved (a name missing, a streak without its action), null if nothing. */
export interface GameProblem {
  readonly key: TranslationKey;
  /** The rule with the problem, null for the game's own settings. */
  readonly ruleId: string | null;
}

/**
 * The first problem of `game`, checked before it is sent (the server checks the same, `Game.Validate`). Names are
 * not too long: the fields take `maxNameLength` characters at most.
 */
export function gameProblem(game: GameDocument): GameProblem | null {
  if (!game.name.trim()) return { key: 'errors.game.nameRequired', ruleId: null };
  for (const rule of game.rules) {
    if (!rule.name.trim()) return { key: 'errors.rule.nameRequired', ruleId: rule.id };
    const base = rule.streak && game.rules.find((r) => r.id === rule.streak!.baseRuleId);
    if (rule.streak && base?.type !== 'positive')
      return { key: 'errors.rule.streakBase', ruleId: rule.id };
  }
  return null;
}

/** The game with its texts as the server keeps them (without spaces around them). */
export function trimGame(game: GameDocument): GameDocument {
  return {
    ...game,
    name: game.name.trim(),
    description: game.description.trim(),
    rules: game.rules.map((rule) => ({
      ...rule,
      name: rule.name.trim(),
      description: rule.description.trim(),
    })),
  };
}
