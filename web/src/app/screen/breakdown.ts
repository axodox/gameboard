import { MatchView, RuleView, TeamMatchView } from '../core/api/models';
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
 * The breakdown of a team in a match, in the order of the game's rules: objectives with a check when reached (a
 * report waiting for the referee is "Claimed", it does not count yet), the first team bonus as a line of its own, and
 * the count and points of every action.
 */
export function breakdown(match: MatchView, team: TeamMatchView, i18n: I18n): BreakdownRow[] {
  // The screen view has every team's breakdown, and a line for every rule of the match
  const lines = new Map(team.rules!.map((line) => [line.ruleId, line]));
  const rows: BreakdownRow[] = [];
  for (const rule of match.game.rules) {
    const line = lines.get(rule.id)!;
    if (isObjective(rule)) {
      const reached = line.claim === 'approved';
      rows.push({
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
      });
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
    } else {
      const negative = rule.type === 'negative';
      rows.push({
        key: rule.id,
        label: rule.name,
        icon: negative ? 'minus' : 'plus',
        count: `×${i18n.number(line.counted)}`,
        points: i18n.signed(line.points),
        tone: negative ? 'negative' : 'normal',
        note: line.adjustment
          ? i18n.t('screen.adjusted', { delta: i18n.signed(line.adjustment) })
          : null,
      });
    }
  }
  return rows;
}

/** Objectives (and the game ending one) are reported once and approved by the referee, not counted. */
export function isObjective(rule: RuleView): boolean {
  return rule.type === 'objective' || rule.type === 'finish';
}
