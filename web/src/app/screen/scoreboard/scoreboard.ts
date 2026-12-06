import {
  ChangeDetectionStrategy,
  Component,
  computed,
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
import { itemTitle, minutes } from '../../shared/event-texts';
import { breakdown, BreakdownRow } from '../breakdown';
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
  imports: [ScreenMember, RowIcon, TranslatePipe, NumberPipe, ClockPipe],
  templateUrl: './scoreboard.html',
  styleUrl: './scoreboard.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Scoreboard {
  readonly view = input.required<EventView>();

  private readonly i18n = inject(I18n);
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

  /** The density of the breakdown rows: both panels have the rows of the same game. */
  protected readonly density = computed(() => {
    const rows = this.panels()[0].rows.length;
    return rows > tinyRows ? 'tiny' : rows > compactRows ? 'compact' : '';
  });

  /**
   * The room the members of the larger team need, in rem: the gap between the panels is generous and only shrinks
   * when the avatars need the space (wider screens widen it, see the styles).
   */
  protected readonly needed = computed(() => {
    const count = Math.max(...this.teams().map((team) => team.members.length));
    return `${count * 6.5 + (count - 1) + 7}rem`;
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
      length: minutes(item.game ? item.game.matchSeconds : item.breakSeconds!, this.i18n),
    };
  }
}
