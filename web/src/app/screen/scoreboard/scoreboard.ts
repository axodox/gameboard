import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import {
  AgendaItemView,
  EventView,
  MemberMatchView,
  MemberView,
  TeamMatchView,
  TeamView,
} from '../../core/api/models';
import { withAlpha } from '../../core/color/color';
import { I18n } from '../../core/i18n/i18n';
import { ClockPipe, NumberPipe, TranslatePipe } from '../../core/i18n/pipes';
import { secondsUntil, serverClock } from '../../core/live/server-clock';
import { HudStage } from '../../shared/hud-stage/hud-stage';
import { itemLength, itemTitle } from '../../shared/event-texts';
import { AutoScroll } from '../auto-scroll';
import { breakdown, BreakdownRow, breakdownSize } from '../breakdown';
import { memberZooms, membersHeight, MemberRows, memberWidth, perRow } from '../member-fit';
import { RowIcon } from '../row-icon';
import { comingItems, matchCount, sides } from '../screen-state';
import { RoundCues, ScreenSound } from '../screen-sound';
import { ScreenMember } from '../screen-member';

/** A member on the scoreboard, with the role tags of the round ("Playing → spy"). */
interface MemberCard {
  readonly member: MemberView;
  readonly score: number;
  readonly playing: boolean;
  readonly spy: boolean;
  readonly heat: number;
  readonly tag: string;
  readonly nextTag: string;
  readonly tagColor: string;
}

/** A team's panel; the right one is mirrored, so the match scores sit at the outer edges of the screen. */
interface Panel {
  readonly team: TeamView;
  readonly line: TeamMatchView;
  readonly mirrored: boolean;
  readonly glow: string;
  readonly soft: string;
  readonly rows: BreakdownRow[];
  readonly members: MemberCard[];
  /** Seconds until the team's next spy swap, null without one. */
  readonly spySwap: number | null;
}

/** An agenda item in the header ("Up next", "Later"). */
interface Coming {
  readonly title: string;
  readonly length: string;
}

/** Rows of the breakdown above which the rows get smaller, so a game with many rules still fits. */
const compactRows = 7;
const tinyRows = 10;

/** The sizes of the breakdown rows (rem), from the largest: the class of the rows, a row's height, the gap. */
const densities = [
  { name: '', row: 2.25, gap: 0.25 },
  { name: 'compact', row: 1.75, gap: 0.25 },
  { name: 'tiny', row: 1.375, gap: 0.125 },
] as const;

/** The members of a panel, with the line of their role tags. */
const crew: MemberRows = { height: 8.6, gap: 1 };

/**
 * The height of the screen (rem) which is not left to the breakdown rows and the members: the page's padding, the
 * header, the panel's padding, the team's name and score, the members' heading and the gaps, and half a rem to
 * spare. The hot seat round adds its countdown and bar below the panels.
 */
const fixedHeight = 31.3;
const roundHeight = 8;

/**
 * The width of the screen (rem) which is not left to the members of the two panels: the page's padding, the
 * smallest gap between the panels and the padding of both panels.
 */
const fixedWidth = 16.75;
/** The panel's padding and some room to spare, around its members (rem). */
const panelPadding = 7;

/** The countdown of the match turns red in its last minute, the hot seat countdown yellow in its last seconds. */
const lastMinute = 60;
const roundEnding = 10;

/**
 * The live scoreboard of a running match: the match clock between the event totals, "Up next" and "Later", a mirrored
 * panel for each team (the match score as the largest number, the score before the match, the breakdown and the
 * members with their scores and roles), and in hot seat games the round countdown with the gong and the ticks before
 * it. Scores come from the teams' reports: the match end screen shows the certified ones.
 */
@Component({
  selector: 'app-scoreboard',
  imports: [ScreenMember, RowIcon, AutoScroll, TranslatePipe, NumberPipe, ClockPipe],
  templateUrl: './scoreboard.html',
  styleUrl: './scoreboard.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Scoreboard {
  readonly view = input.required<EventView>();

  private readonly i18n = inject(I18n);
  private readonly hud = inject(HudStage);
  private readonly now = serverClock();
  private readonly cues = new RoundCues(inject(ScreenSound));

  // The scoreboard is only shown while a match runs, between two teams
  protected readonly match = computed(() => this.view().match!);
  protected readonly teams = computed(() => sides(this.view()));
  protected readonly total = computed(() => matchCount(this.view()));
  protected readonly hotSeat = computed(() => this.match().game.hotSeatSeconds > 0);

  protected readonly timeLeft = computed(() => {
    const match = this.match();
    return match.endsAt
      ? Math.max(0, secondsUntil(match.endsAt, this.now()))
      : match.timeLeftSeconds;
  });
  protected readonly lastMinute = computed(() => this.timeLeft() <= lastMinute);

  protected readonly coming = computed<Coming[]>(() =>
    comingItems(this.view(), this.match().itemId)
      .slice(0, 2)
      .map((item) => this.describe(item)),
  );

  protected readonly panels = computed<Panel[]>(() => {
    const match = this.match();
    const best = Math.max(0, ...match.teams.flatMap((line) => line.members.map((m) => m.score)));
    return this.teams().map((team, index) => {
      const line = match.teams.find((l) => l.teamId === team.id)!;
      const roles = new Map(line.members.map((m) => [m.memberId, m]));
      return {
        team,
        line,
        mirrored: index === 1,
        glow: withAlpha(team.color, 0.35),
        soft: withAlpha(team.color, 0.18),
        rows: breakdown(match, line, this.i18n),
        members: team.members.map((member) =>
          this.card(member, team.color, roles.get(member.id), best),
        ),
        spySwap:
          match.game.spySwapSeconds > 0 && line.spySwapAt
            ? Math.max(0, secondsUntil(line.spySwapAt, this.now()))
            : null,
      };
    });
  });

  /**
   * How the breakdown and the members share the height of the panels: the rows get smaller for games with many rules
   * (both panels have the rows of the same game), and when the members of the larger team would not fit below them
   * the rows get smaller still, then the members (the event start does the same). The sizes are worked out for every
   * row the game can have, not only the rows the teams scored with so far: they stay the same for the whole match, so
   * the rows never shrink and the members never move while rows appear. Also the room the members need
   * (`needed`, in rem): the gap between the panels is generous and only shrinks when the avatars need the space
   * (wider screens widen it, see the styles).
   */
  protected readonly layout = computed(() => {
    const screen = this.hud.rem();
    const rows = breakdownSize(this.match());
    const count = Math.max(...this.teams().map((team) => team.members.length));
    const width = (screen.width - fixedWidth) / 2;
    const height = screen.height - fixedHeight - (this.match().round ? roundHeight : 0);
    const first = rows > tinyRows ? 2 : rows > compactRows ? 1 : 0;
    const options = memberZooms.flatMap((zoom) =>
      densities.slice(first).map((density) => ({ zoom, density })),
    );
    const fits = ({ zoom, density }: (typeof options)[number]) =>
      rows * density.row + (rows - 1) * density.gap + membersHeight(crew, count, width, zoom) <=
      height;
    const { zoom, density } = options.find(fits) ?? options.at(-1)!;
    const inRow = Math.min(count, perRow(crew, width, zoom));
    return {
      zoom,
      density: density.name,
      needed: `${(inRow * (memberWidth + crew.gap) - crew.gap) * zoom + panelPadding}rem`,
    };
  });

  /** The hot seat round: its countdown and how far it is, null outside hot seat games. */
  protected readonly round = computed(() => {
    const round = this.match().round;
    if (!round) return null;
    const left = round.endsAt ? Math.max(0, secondsUntil(round.endsAt, this.now())) : round.seconds;
    return {
      number: round.number,
      left,
      ending: left <= roundEnding,
      // Each side fills half of the bar, so the two touch in the middle when the round ends
      fill: (1 - left / round.seconds) * 50,
    };
  });

  constructor() {
    effect(() => {
      const round = this.round();
      untracked(() => this.cues.update(round?.number ?? null, round?.left ?? 0));
    });
    // A round which ends with the scoreboard (a queued break starts) still gets its gong
    inject(DestroyRef).onDestroy(() => this.cues.leave());
  }

  private card(
    member: MemberView,
    color: string,
    role: MemberMatchView | undefined,
    best: number,
  ): MemberCard {
    // Members added since the view was made have no role yet
    const current = role?.role ?? 'none';
    const next = role?.next ?? 'none';
    const score = role?.score ?? 0;
    const t = (key: Parameters<I18n['t']>[0]) => this.i18n.t(key);
    const toNext =
      next === 'player' ? t('screen.role.toPlay') : next === 'spy' ? t('screen.role.toSpy') : '';
    let tag = '';
    let nextTag = '';
    let tagColor = 'var(--text-3)';
    switch (current) {
      case 'playing':
        [tag, nextTag, tagColor] = [t('screen.role.playing'), toNext, color];
        break;
      case 'spying':
        [tag, nextTag, tagColor] = [t('screen.role.spying'), toNext, '#D6DEEE'];
        break;
      case 'playerAndSpy':
        [tag, tagColor] = [t('screen.role.solo'), color];
        break;
      case 'off':
        tag = t('screen.role.off');
        break;
      default:
        if (next === 'player') [tag, tagColor] = [t('screen.role.nextPlayer'), 'var(--text)'];
        else if (next === 'spy') [tag, tagColor] = [t('screen.role.nextSpy'), '#B8C4D9'];
    }
    const spy = current === 'spying';
    const heat = best > 0 ? Math.max(0, score) / best : 0;
    return {
      member,
      score,
      playing: current === 'playing',
      spy,
      heat: spy ? heat / 2 : heat,
      tag,
      nextTag,
      tagColor,
    };
  }

  private describe(item: AgendaItemView): Coming {
    return {
      title: itemTitle(item, this.i18n),
      length: itemLength(item, this.i18n),
    };
  }
}
