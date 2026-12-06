import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { AgendaItemView, EventView, GameView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TimeOfDayPipe, TranslatePipe } from '../../core/i18n/pipes';
import { gameMode, itemLength } from '../../shared/event-texts';
import { HudStage } from '../../shared/hud-stage/hud-stage';
import { AutoScroll } from '../auto-scroll';
import { fitZoom, namedMembers } from '../member-fit';
import { QrCode } from '../qr-code';
import { nextMatch } from '../screen-state';
import { ScreenMember } from '../screen-member';
import { joinLink, shownLink, siteAddress } from '../site-address';

/** A line of the agenda. */
interface AgendaLine {
  readonly id: string;
  readonly time: string;
  readonly title: string;
  readonly detail: string;
  readonly length: string;
  readonly isBreak: boolean;
}

/**
 * The height of the screen (rem) the teams do not get: the page's padding, the header without the description, the
 * gaps around the main part, the footer, and the label above the teams.
 */
const fixedHeight = 19.75;
/** The description below the event's name, with its gap (rem): one line. */
const descriptionHeight = 2.725;
/** The width of the screen (rem) the members do not get: the page's padding, the links, the agenda, the gaps. */
const fixedWidth = 69;
/** A team's card around its members (rem): the padding, the name, the gap; and the gap to the card above it. */
const teamHeight = 8.625;
/** The card of a free slot with the gap above it (rem). */
const freeHeight = 9.25;

/**
 * The big screen before the first match: the event's name and description, the QR codes of the team page and the
 * referee page (with the laptop's network address, so phones can open them), the teams with their members as they
 * register (a free slot waits for its team), and the agenda with its approximate times.
 */
@Component({
  selector: 'app-event-start',
  imports: [AutoScroll, QrCode, ScreenMember, TranslatePipe, TimeOfDayPipe],
  templateUrl: './event-start.html',
  styleUrl: './event-start.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventStart {
  readonly view = input.required<EventView>();

  private readonly i18n = inject(I18n);
  private readonly hud = inject(HudStage);
  /** The address phones open the website at, null until the server said it. */
  protected readonly site = siteAddress();

  protected readonly teamLink = computed(() => this.link('team'));
  protected readonly refereeLink = computed(() => this.link('referee'));

  /** The team slots still free: each waits for its team. */
  protected readonly freeSlots = computed(() =>
    Array.from(
      { length: Math.max(0, this.view().maxTeams - this.view().teams.length) },
      (_, i) => i,
    ),
  );

  /**
   * Smaller members for large teams, so the teams still fit the screen: the largest zoom at which the members of the
   * largest team fit their share of the height left beside the codes and the agenda (on the reference screen six
   * members fill a row at full size, eight at 80 %, two rows up to 16, ten at 65 %). Teams which do not fit even at
   * the smallest zoom (a screen zoomed in) scroll.
   */
  protected readonly memberZoom = computed(() => {
    const screen = this.hud.rem();
    const teams = this.view().teams;
    const most = Math.max(...teams.map((team) => team.members.length), 0);
    const height =
      screen.height -
      fixedHeight -
      (this.view().description ? descriptionHeight : 0) -
      this.freeSlots().length * freeHeight;
    return fitZoom(
      namedMembers,
      most,
      screen.width - fixedWidth,
      height / Math.max(1, teams.length) - teamHeight,
    );
  });

  protected readonly agenda = computed<AgendaLine[]>(() =>
    this.view()
      .agenda.filter((item) => item.isActive)
      .map((item) => this.line(item)),
  );
  protected readonly span = computed(() => {
    const items = this.view().agenda.filter((item) => item.isActive);
    if (items.length === 0) return null;
    return this.i18n.t('screen.approx', {
      from: this.i18n.timeOfDay(items[0].start),
      to: this.i18n.timeOfDay(this.view().estimatedEnd),
    });
  });

  /** What the screen waits for: the referee's start, or the scheduled start of the first match. */
  protected readonly waiting = computed(() => {
    const next = nextMatch(this.view());
    if (!next) return this.i18n.t('screen.waitingReferee');
    return next.scheduledStart
      ? this.i18n.t('screen.startsAt', {
          number: next.number,
          time: this.i18n.timeOfDay(next.scheduledStart),
        })
      : this.i18n.t('screen.waitingStart', { number: next.number });
  });

  /** The address shown under a code. */
  protected readonly shownLink = shownLink;

  private link(page: 'team' | 'referee'): string | null {
    const site = this.site();
    return site ? joinLink(site, this.view().id, page) : null;
  }

  /** The game mode without the round length, which would not fit the agenda's line. */
  private mode(game: GameView): string {
    if (game.hotSeatSeconds === 0) return gameMode(game, this.i18n);
    return this.i18n.t(game.spySwapSeconds > 0 ? 'screen.hotSeatSpies' : 'screen.hotSeat');
  }

  private line(item: AgendaItemView): AgendaLine {
    const game = item.game;
    return {
      id: item.id,
      time: item.start,
      title: game ? game.name : this.i18n.t('screen.break'),
      detail: game
        ? `${this.i18n.t('screen.match', { number: item.number })} · ${this.mode(game)}`
        : '',
      length: itemLength(item, this.i18n),
      isBreak: !game,
    };
  }
}
