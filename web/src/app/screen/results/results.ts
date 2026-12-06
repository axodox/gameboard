import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { EventView, TeamView } from '../../core/api/models';
import { withAlpha } from '../../core/color/color';
import { I18n } from '../../core/i18n/i18n';
import { NumberPipe, TranslatePipe } from '../../core/i18n/pipes';
import { HudStage } from '../../shared/hud-stage/hud-stage';
import { fitZoom, memberZooms, membersHeight, namedMembers } from '../member-fit';
import { headlineSize, sides, winnerOf } from '../screen-state';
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
  readonly won: boolean;
}

const grey = 'var(--text-3)';

/** Match cards in one row at most; more go on two rows. Cards are smaller from six on. */
const cardsInRow = 6;
const compactCards = 5;

/**
 * The heights (rem) the members of the rosters do not get: the page's padding, the header, the gaps, the roster's
 * heading and half a rem to spare (`fixed`); the hero before and after the reveal (with the trophy). The short
 * layout, for a screen too low for the rosters below the full hero (a screen zoomed in, very large teams), has
 * smaller gaps and a smaller hero, and always the compact match cards.
 */
const heights = {
  full: { fixed: 17.4, hidden: 18.75, revealed: 21.75 },
  short: { fixed: 15.5, hidden: 13.6, revealed: 16.7 },
};
/** The height (rem) of a row of match cards, and the gap between rows. */
const cardHeight = { normal: 11.5, compact: 9.15 };
const cardGap = 1.25;
/** The width (rem) the rosters do not get: the page's padding, the footer's gaps and the thanks in the middle. */
const fixedWidth = 40;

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
  private readonly hud = inject(HudStage);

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
    this.teams().map((team) => ({ team, won: this.winners().includes(team.id) })),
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
        const won = winnerOf(a, b);
        const leader = won === null ? null : [left, right][won];
        return {
          id: item.id,
          label,
          game,
          scores: [this.i18n.number(a), this.i18n.number(b)],
          colors: [won === 0 ? left.color : grey, won === 1 ? right.color : grey],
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
  /** The cards of six matches fit a row; more go on two rows. */
  protected readonly columns = computed(() => {
    const count = this.matches().length;
    return count <= cardsInRow ? Math.max(1, count) : Math.ceil(count / 2);
  });
  /** Smaller cards for many matches, so the rosters keep their room. */
  private readonly manyMatches = computed(() => this.matches().length > compactCards);

  /**
   * The layout of the page: whether it is the short one, and the zoom of the rosters' members, as large as the height
   * left below the hero and the match cards allows, so large teams still fit the screen (with a smaller zoom more
   * members fit a row). The full layout is kept while the members fit it at some zoom.
   */
  protected readonly layout = computed(() => {
    const screen = this.hud.rem();
    const count = Math.max(...this.teams().map((team) => team.members.length));
    const width = (screen.width - fixedWidth) / 2;
    const rows = Math.ceil(this.matches().length / this.columns());
    const room = (short: boolean) => {
      const sizes = short ? heights.short : heights.full;
      const card = short || this.manyMatches() ? cardHeight.compact : cardHeight.normal;
      return (
        screen.height -
        sizes.fixed -
        (this.revealed() ? sizes.revealed : sizes.hidden) -
        (rows * card + (rows - 1) * cardGap)
      );
    };
    const short = membersHeight(namedMembers, count, width, memberZooms.at(-1)!) > room(false);
    return { short, zoom: fitZoom(namedMembers, count, width, room(short)) };
  });
  /** The compact match cards: for many matches, and in the short layout. */
  protected readonly compact = computed(() => this.manyMatches() || this.layout().short);

  protected readonly hero = computed(() => {
    const [left, right] = this.teams();
    if (this.tie()) {
      return {
        title: this.i18n.t('screen.tie'),
        size: '4.5rem',
        color: 'var(--yellow)',
        glow: 'rgba(255, 210, 122, 0.5)',
        text: `${this.i18n.t('screen.equalTotals')} · ${this.i18n.t('screen.matchesWon', { won: this.won() })}`,
      };
    }
    const winner = left.id === this.winners()[0] ? left : right;
    const loser = winner === left ? right : left;
    const margin = winner.total! - loser.total!;
    const by = this.i18n.t('screen.byPoints', { count: margin, points: this.i18n.number(margin) });
    const matches =
      loser.matchesWon > winner.matchesWon
        ? this.i18n.t('screen.moreMatches', { team: loser.name, won: this.won() })
        : this.i18n.t('screen.matchesWon', { won: this.won() });
    const title = this.i18n.t('screen.eventWinner', { team: winner.name });
    return {
      title,
      size: headlineSize(title, 4.5),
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

  /**
   * "17:30 – 19:48 · 5 matches · 9 players": from the start of the first match to the finish, as the event's card on
   * the games and events page says (the results are shown once the event is finished, after every match was played).
   */
  protected readonly summary = computed(() => {
    const view = this.view();
    const first = view.agenda.find((item) => item.kind === 'match')!;
    const players = view.teams.reduce((sum, team) => sum + team.members.length, 0);
    return [
      `${this.i18n.timeOfDay(first.start)} – ${this.i18n.timeOfDay(view.finishedAt!)}`,
      this.i18n.t('screen.matches', { count: this.matches().length }),
      this.i18n.t('screen.players', { count: players }),
    ].join(' · ');
  });
}
