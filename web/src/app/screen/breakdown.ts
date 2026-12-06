import { MatchView, RuleScoreView, RuleView, TeamMatchView } from '../core/api/models';
import { I18n } from '../core/i18n/i18n';

/** A line of a team's breakdown on the scoreboard and the match end. */
export interface BreakdownRow {
  readonly key: string;
  readonly label: string;
  /** The round icon: a check for a reached objective, a cross for one not reached, + or − for actions. */
  readonly icon: 'check' | 'cross' | 'plus' | 'minus';
  readonly count: string;
  readonly points: string;
  /** Penalties are pink, objectives not reached grey. */
  readonly tone: 'normal' | 'negative' | 'muted';
  /** The referee's correction of the count ("referee +1"), when there is one. */
  readonly note: string | null;
}

const dash = '—';

/**
 * The breakdown of a team in a match, the rows which brought the team the most points first: objectives with a check
 * when reached (a report waiting for the referee is "Claimed", it does not count yet), the first team bonus as a line
 * of its own right below its objective, and the count and points of every action.
 *
 * The rows are ordered by the size of their points, so a large penalty is near the top as well; an objective and its
 * first team bonus stay together, by the sum of the two. Rows with the same points (all the rules which brought
 * nothing yet, for example) keep the order of the game's rules, which the organizer sets in the game editor.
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

/** The rows of a rule: one, or two for an objective with a first team bonus. */
function ruleRows(rule: RuleView, line: RuleScoreView, i18n: I18n): BreakdownRow[] {
  if (!isObjective(rule)) {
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
  const reached = line.claim === 'approved';
  const rows: BreakdownRow[] = [
    {
      key: rule.id,
      label: rule.name,
      icon: reached ? 'check' : 'cross',
      count: reached
        ? i18n.t('screen.done')
        : line.claim === 'pending'
          ? i18n.t('screen.claimed')
          : dash,
      points: reached ? i18n.signed(line.points - line.bonus) : dash,
      tone: reached ? 'normal' : 'muted',
      note: null,
    },
  ];
  if (rule.firstTeamBonus !== null) {
    rows.push({
      key: `${rule.id}-first`,
      label: i18n.t('screen.firstTeam', { rule: rule.name }),
      icon: line.isFirst ? 'check' : 'cross',
      count: line.isFirst ? i18n.t('screen.bonus') : dash,
      points: line.isFirst ? i18n.signed(line.bonus) : dash,
      tone: line.isFirst ? 'normal' : 'muted',
      note: null,
    });
  }
  return rows;
}

/** Objectives (and the game ending one) are reported once and approved by the referee, not counted. */
export function isObjective(rule: RuleView): boolean {
  return rule.type === 'objective' || rule.type === 'finish';
}
