import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { EventView, TeamView } from '../../core/api/models';
import { withAlpha } from '../../core/color/color';
import { I18n } from '../../core/i18n/i18n';
import { NumberPipe, TranslatePipe } from '../../core/i18n/pipes';
import { sides } from '../screen-state';
import { ScreenMember } from '../screen-member';

/** A match card of the results. */
interface MatchCard {
  readonly id: string;
  readonly label: string;
  readonly game: string;
  readonly scores: [string, string];
  /** The winner's color for each side's score (grey for the other), the top border and the winner line. */
  readonly colors: [string, string];
  readonly accent: string;
  readonly winner: string;
}

/** A side of the final results. */
interface Side {
  readonly team: TeamView;
  readonly title: string;
  readonly won: boolean;
}

const grey = 'var(--text-3)';

/**
 * The final results: once the referee finishes the event, "And the winner is…" with the event totals hidden and the
 * matches won; once the winner is revealed, the winning team with a trophy and the event totals (or "It's a tie!
 * Both teams win"). Below, every match with its score and winner, and the team rosters.
 */
@Component({
  selector: 'app-results',
  imports: [ScreenMember, TranslatePipe, NumberPipe],
  templateUrl: './results.html',
  styleUrl: './results.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Results {
  readonly view = input.required<EventView>();

  private readonly i18n = inject(I18n);

  protected readonly teams = computed(() => sides(this.view()));
  protected readonly revealed = computed(() => this.view().winners !== null);
  private readonly winners = computed(() => this.view().winners ?? []);
  private readonly tie = computed(() => this.winners().length > 1);
  /** "3 : 2". */
  private readonly won = computed(() =>
    this.teams()
      .map((team) => team.matchesWon)
      .join(' : '),
  );

  protected readonly sides = computed<Side[]>(() =>
    this.teams().map((team) => {
      const won = this.winners().includes(team.id);
      return {
        team,
        won,
        title: won ? this.i18n.t('screen.winners', { team: team.name }) : team.name,
      };
    }),
  );

  /** The played matches which count, and the abandoned ones (excluded matches are left out). */
  protected readonly matches = computed<MatchCard[]>(() => {
    const [left, right] = this.teams();
    return this.view()
      .agenda.filter((item) => item.kind === 'match' && item.isActive && item.result !== null)
      .map((item) => {
        const result = item.result!;
        const label = this.i18n.t('screen.match', { number: item.number });
        const game = item.game!.name;
        if (result.isAbandoned) {
          return {
            id: item.id,
            label,
            game,
            scores: ['—', '—'],
            colors: [grey, grey],
            accent: 'var(--red)',
            winner: this.i18n.t('screen.abandonedShort'),
          };
        }
        const [a, b] = [result.scores[left.id], result.scores[right.id]];
        const leader = a > b ? left : b > a ? right : null;
        return {
          id: item.id,
          label,
          game,
          scores: [this.i18n.number(a), this.i18n.number(b)],
          colors: [a > b ? left.color : grey, b > a ? right.color : grey],
          accent: leader ? leader.color : 'var(--yellow)',
          winner: leader
            ? this.i18n.t('screen.winsBy', {
                team: leader.name,
                points: this.i18n.number(Math.abs(a - b)),
              })
            : this.i18n.t('screen.drawShort'),
        };
      });
  });
  /** The cards of five matches fit a row; more go on two rows. */
  protected readonly columns = computed(() => {
    const count = this.matches().length;
    return count <= 5 ? Math.max(1, count) : Math.ceil(count / 2);
  });

  protected readonly hero = computed(() => {
    const [left, right] = this.teams();
    if (this.tie()) {
      return {
        title: this.i18n.t('screen.tie'),
        color: 'var(--yellow)',
        glow: 'rgba(255, 210, 122, 0.5)',
        text: `${this.i18n.t('screen.equalTotals')} · ${this.i18n.t('screen.matchesWon', { won: this.won() })}`,
      };
    }
    const winner = left.id === this.winners()[0] ? left : right;
    const loser = winner === left ? right : left;
    const by = this.i18n.t('screen.byPoints', { count: winner.total! - loser.total! });
    const matches =
      loser.matchesWon > winner.matchesWon
        ? this.i18n.t('screen.moreMatches', { team: loser.name, won: this.won() })
        : this.i18n.t('screen.matchesWon', { won: this.won() });
    return {
      title: this.i18n.t('screen.eventWinner', { team: winner.name }),
      color: winner.color,
      glow: withAlpha(winner.color, 0.6),
      text: `${by} · ${matches}`,
    };
  });

  /** A total kept secret: "?,???" ("? ???" in Hungarian). */
  protected readonly hiddenScore = computed(() => this.i18n.number(1000).replace(/\d/g, '?'));
  protected readonly hiddenText = computed(() =>
    this.i18n.t('screen.hiddenTotals', { won: this.won() }),
  );

  /** "17:30 – 19:48 · 5 matches · 9 players". */
  protected readonly summary = computed(() => {
    const view = this.view();
    const items = view.agenda.filter((item) => item.isActive);
    const players = view.teams.reduce((sum, team) => sum + team.members.length, 0);
    return [
      `${this.i18n.timeOfDay(items[0].start)} – ${this.i18n.timeOfDay(items.at(-1)!.end)}`,
      this.i18n.t('screen.matches', { count: this.matches().length }),
      this.i18n.t('screen.players', { count: players }),
    ].join(' · ');
  });
}
