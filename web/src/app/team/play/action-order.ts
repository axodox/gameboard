/**
 * The order of the team phone's actions (the rules counted with + and −): the game's order, or the phone's own order
 * of rule ids, made with "Most used first" and kept on the device for the game (see `TeamScoring`).
 */

/** Something with a rule id: a rule, or a row of the scoring screen. */
interface WithId {
  readonly id: string;
}

/**
 * `rules` in the phone's own order: the rules of `saved` first, in its order, then the rules it does not name (added to
 * the game since, or switched on for this match) in the game's order. Ids of `saved` which are not in `rules` (rules
 * switched off) are left out. A stored value this app did not write (not a list of ids) counts as no order.
 */
export function inSavedOrder<T extends WithId>(rules: readonly T[], saved: unknown): T[] {
  const ids = savedIds(saved);
  const place = new Map(ids.map((id, index) => [id, index]));
  const named = rules.filter((rule) => place.has(rule.id));
  named.sort((a, b) => place.get(a.id)! - place.get(b.id)!);
  return [...named, ...rules.filter((rule) => !place.has(rule.id))];
}

/** Whether `saved` puts at least one of `rules` in an order of the phone's own (the "Game order" line shows). */
export function hasSavedOrder(rules: readonly WithId[], saved: unknown): boolean {
  const ids = new Set(savedIds(saved));
  return rules.some((rule) => ids.has(rule.id));
}

/**
 * The ids of `rules` (in the game's order) with the most used first: by `count`, larger first; equal counts keep the
 * game's order (a stable sort), so sorting again with the same counts gives the same order.
 */
export function mostUsedFirst<T extends WithId>(rules: readonly T[], count: (rule: T) => number): string[] {
  return [...rules].sort((a, b) => count(b) - count(a)).map((rule) => rule.id);
}

function savedIds(saved: unknown): string[] {
  return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
}
