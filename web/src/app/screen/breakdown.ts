import { MatchView, RuleScoreView, RuleView, TeamMatchView } from '../core/api/models';
import { I18n } from '../core/i18n/i18n';

/** A line of a team's breakdown on the scoreboard and the match end. */
export interface BreakdownRow {
  readonly key: string;
  readonly label: string;
  /** The round icon: a check for a reached objective, a cross for a claim not decided yet, + or − for actions. */
  readonly icon: 'check' | 'cross' | 'plus' | 'minus';
  readonly count: string;
  readonly points: string;
  /** Penalties are pink, claims waiting for the referee grey. */
  readonly tone: 'normal' | 'negative' | 'muted';
  /** The referee's correction of the count ("referee +1"), when there is one. */
  readonly note: string | null;
}

const dash = '—';

/**
 * The breakdown of a team in a match: only the rules the team scored with, the rows which brought the team the most
 * points first. Objectives with a check once reached (a report waiting for the referee is "Claimed", it does not count
 * yet), the first team bonus as a line of its own right below its objective once won, and the count and points of
 * the actions counted at least once (penalties too, and an action the referee's correction took back to ×0, whose
 * note says so). An objective not reached (a rejected claim too), a bonus not won and an action at ×0 have no row, so
 * each team's panel lists what the team did; the screens show an empty list as "No points yet".
 *
 * The rows are ordered by the size of their points, so a large penalty is near the top as well; an objective and its
 * first team bonus stay together, by the sum of the two. Rows with the same points (a claim and an action the referee
 * took back to ×0, for example) keep the order of the game's rules, which the organizer sets in the game editor.
 */
export function breakdown(match: MatchView, team: TeamMatchView, i18n: I18n): BreakdownRow[] {
  // The screen view has every team's breakdown, and a line for every rule of the match
  const lines = new Map(team.rules!.map((line) => [line.ruleId, line]));
  const groups = match.game.rules.map((rule) => {
    const line = lines.get(rule.id)!;
    // An objective's points include its first team bonus, and are only counted once the referee approved it
    return { weight: Math.abs(line.points), rows: ruleRows(rule, line, i18n) };
  });
  // A stable sort: equal points keep the order of the game's rules
  return groups.sort((a, b) => b.weight - a.weight).flatMap((group) => group.rows);
}

/** The most rows a team's breakdown of `match` can have: a row per rule, and one per first team bonus. */
export function breakdownSize(match: MatchView): number {
  return match.game.rules.reduce(
    (size, rule) => size + (isObjective(rule) && rule.firstTeamBonus !== null ? 2 : 1),
    0,
  );
}

/** The rows of a rule the team scored with: one, or two for an objective whose first team bonus it won; else none. */
function ruleRows(rule: RuleView, line: RuleScoreView, i18n: I18n): BreakdownRow[] {
  if (!isObjective(rule)) {
    if (line.counted === 0 && line.adjustment === 0) return [];
    const negative = rule.type === 'negative';
    return [
      {
        key: rule.id,
        label: rule.name,
        icon: negative ? 'minus' : 'plus',
        count: `×${i18n.number(line.counted)}`,
        points: i18n.signed(line.points),
        tone: negative ? 'negative' : 'normal',
        note: line.adjustment
          ? i18n.t('screen.adjusted', { delta: i18n.signed(line.adjustment) })
          : null,
      },
    ];
  }
  // Not reported, or rejected: nothing to show. A claim waiting for the referee shows, as it is about to count.
  if (line.claim !== 'approved' && line.claim !== 'pending') return [];
  const reached = line.claim === 'approved';
  const rows: BreakdownRow[] = [
    {
      key: rule.id,
      label: rule.name,
      icon: reached ? 'check' : 'cross',
      count: i18n.t(reached ? 'screen.done' : 'screen.claimed'),
      points: reached ? i18n.signed(line.points - line.bonus) : dash,
      tone: reached ? 'normal' : 'muted',
      note: null,
    },
  ];
  // The first team bonus goes to the earliest approved claim
  if (line.isFirst) {
    rows.push({
      key: `${rule.id}-first`,
      label: i18n.t('screen.firstTeam', { rule: rule.name }),
      icon: 'check',
      count: i18n.t('screen.bonus'),
      points: i18n.signed(line.bonus),
      tone: 'normal',
      note: null,
    });
  }
  return rows;
}

/** Objectives (and the game ending one) are reported once and approved by the referee, not counted. */
export function isObjective(rule: RuleView): boolean {
  return rule.type === 'objective' || rule.type === 'finish';
}
