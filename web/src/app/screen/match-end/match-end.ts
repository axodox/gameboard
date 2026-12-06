import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { EventView, MemberView, TeamView } from '../../core/api/models';
import { withAlpha } from '../../core/color/color';
import { I18n } from '../../core/i18n/i18n';
import { NumberPipe, SignedPipe, TranslatePipe } from '../../core/i18n/pipes';
import { itemLength, itemTitle } from '../../shared/event-texts';
import { AutoScroll } from '../auto-scroll';
import { breakdown, BreakdownRow } from '../breakdown';
import { RowIcon } from '../row-icon';
import { comingItems, headlineSize, leaders, matchCount, sides } from '../screen-state';
import { ScreenMember } from '../screen-member';

/** A team's side of the match end. */
interface Side {
  readonly team: TeamView;
  readonly score: number;
  readonly soft: string;
  readonly glow: string;
  /** The loser's score is dimmed once the result is certified, abandoned scores are struck through. */
  readonly opacity: number;
  readonly rows: BreakdownRow[];
  readonly before: number;
  readonly delta: number;
  readonly after: number;
  /** The two members with the best scores (above zero). */
  readonly stars: { member: MemberView; score: number }[];
}

/** How many stars of the match each team shows. */
const starCount = 2;

/**
 * The big screen after a match: who won (or a draw, or "Match abandoned"), the scores, each team's breakdown with the
 * referee's corrections, the event totals before and after with who leads, the stars of the match and what comes
 * next. Until the referee certifies, it says the result is waiting for the certification; certified, it stays a
 * minute into the break (see `matchEndSeconds`), and after the last match until the event is finished.
 */
@Component({
  selector: 'app-match-end',
  imports: [ScreenMember, RowIcon, AutoScroll, TranslatePipe, NumberPipe, SignedPipe],
  templateUrl: './match-end.html',
  styleUrl: './match-end.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MatchEnd {
  readonly view = input.required<EventView>();

  private readonly i18n = inject(I18n);

  protected readonly match = computed(() => this.view().match!);
  protected readonly total = computed(() => matchCount(this.view()));
  protected readonly certified = computed(() => this.match().status === 'certified');
  protected readonly abandoned = computed(() => this.match().status === 'abandoned');
  private readonly winners = computed(() => leaders(this.match()));
  private readonly draw = computed(() => this.winners().length > 1);

  protected readonly sides = computed<Side[]>(() => {
    const match = this.match();
    return sides(this.view()).map((team) => {
      const line = match.teams.find((l) => l.teamId === team.id)!;
      const won = this.winners().includes(team.id);
      const delta = this.abandoned() ? 0 : line.total;
      const scores = new Map(line.members.map((m) => [m.memberId, m.score]));
      return {
        team,
        score: line.total,
        soft: withAlpha(team.color, 0.18),
        glow: this.certified() && won ? withAlpha(team.color, 0.55) : 'transparent',
        opacity: this.abandoned() ? 0.35 : this.certified() && !won ? 0.75 : 1,
        rows: breakdown(match, line, this.i18n),
        before: line.before,
        delta,
        after: line.before + delta,
        stars: team.members
          .map((member) => ({ member, score: scores.get(member.id) ?? 0 }))
          .filter((star) => star.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, starCount),
      };
    });
  });

  protected readonly chip = computed(() => {
    const match = this.match();
    if (this.abandoned()) return { text: this.i18n.t('screen.abandonedBy'), color: 'var(--red)' };
    if (this.certified()) return { text: this.i18n.t('screen.certified'), color: 'var(--text)' };
    return {
      text: this.i18n.t(match.isTiePending ? 'screen.tiePending' : 'screen.waitingCertify'),
      color: 'var(--yellow)',
    };
  });

  /** "Match 2 of 5 complete", or "… abandoned". */
  protected readonly progress = computed(() =>
    this.i18n.t(this.abandoned() ? 'screen.abandonedOf' : 'screen.complete', {
      number: this.match().number,
      total: this.total(),
    }),
  );

  protected readonly hero = computed(() => {
    if (this.abandoned())
      return { text: this.i18n.t('screen.abandoned'), color: 'var(--red)', glow: 'transparent' };
    if (!this.certified())
      return { text: this.i18n.t('screen.matchOver'), color: 'var(--text)', glow: 'transparent' };
    if (this.draw()) {
      return {
        text: this.i18n.t('screen.draw'),
        color: 'var(--yellow)',
        glow: 'rgba(255, 210, 122, 0.45)',
      };
    }
    const winner = this.view().teams.find((team) => team.id === this.winners()[0])!;
    return {
      text: this.i18n.t('screen.wins', { team: winner.name }),
      color: winner.color,
      glow: withAlpha(winner.color, 0.55),
    };
  });

  /** The result stays on one line, also with a long team name. */
  protected readonly headline = computed(() => headlineSize(this.hero().text, 4));

  /** Who leads the event after the match, and whether that changed. */
  protected readonly totalsNote = computed(() => {
    if (this.abandoned()) return this.i18n.t('screen.notCounted', { number: this.match().number });
    const [left, right] = this.sides();
    const leader = (a: number, b: number) => Math.sign(a - b);
    const before = leader(left.before, right.before);
    const after = leader(left.after, right.after);
    if (after === 0) return this.i18n.t('screen.level', { points: this.i18n.number(left.after) });
    const ahead = after > 0 ? left : right;
    return this.i18n.t(before === after ? 'screen.keepsLead' : 'screen.takesLead', {
      team: ahead.team.name,
      points: this.i18n.number(Math.abs(left.after - right.after)),
    });
  });

  /**
   * "Break · 10 min", then the item after it; the final results when nothing is left. The break which started with
   * the certification says when it ends ("Break · until 18:30"), as it is already counting down.
   */
  protected readonly upNext = computed(() => {
    const view = this.view();
    const [next, then] = comingItems(view, this.match().itemId);
    if (!next) return { title: this.i18n.t('screen.finalResults'), then: null };
    const length =
      next.status === 'running'
        ? this.i18n.t('screen.until', { time: this.i18n.timeOfDay(view.break!.endsAt) })
        : itemLength(next, this.i18n);
    return {
      title: `${itemTitle(next, this.i18n)} · ${length}`,
      then: then ? this.i18n.t('screen.then', { item: itemTitle(then, this.i18n) }) : null,
    };
  });
}
