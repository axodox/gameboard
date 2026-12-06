import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { ApiClient } from '../../core/api/api-client';
import { AgendaItemView, EventView, GameView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TimeOfDayPipe, TranslatePipe } from '../../core/i18n/pipes';
import { gameMode, minutes } from '../../shared/event-texts';
import { QrCode } from '../qr-code';
import { nextMatch } from '../screen-state';
import { ScreenMember } from '../screen-member';

/** The answer of `GET /api/site-address`. */
interface SiteAddressResponse {
  url: string;
}

/** How often the address of the QR codes is asked again, in ms (the laptop may change networks before the event). */
export const addressRefreshMs = 30_000;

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
 * The big screen before the first match: the event's name and description, the QR codes of the team page and the
 * referee page (with the laptop's network address, so phones can open them), the teams with their members as they
 * register (a free slot waits for its team), and the agenda with its approximate times.
 */
@Component({
  selector: 'app-event-start',
  imports: [QrCode, ScreenMember, TranslatePipe, TimeOfDayPipe],
  templateUrl: './event-start.html',
  styleUrl: './event-start.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventStart {
  readonly view = input.required<EventView>();

  private readonly i18n = inject(I18n);
  private readonly api = inject(ApiClient);
  /** The address phones open the website at, null until the server said it. */
  private readonly site = signal<string | null>(null);

  protected readonly teamLink = computed(() => this.link('team'));
  protected readonly refereeLink = computed(() => this.link('referee'));
  /** The address as shown under the code: the host and the page, the rest of the link is in the code. */
  protected readonly host = computed(() => this.site()?.replace(/^https:\/\//, '') ?? null);

  /** The team slots still free: each waits for its team. */
  protected readonly freeSlots = computed(() =>
    Array.from(
      { length: Math.max(0, this.view().maxTeams - this.view().teams.length) },
      (_, i) => i,
    ),
  );

  /**
   * Smaller members for large teams, so the teams still fit the screen: six members fill a row at full size, eight
   * at 80 % (two rows up to 16), ten at 65 %.
   */
  protected readonly memberZoom = computed(() => {
    const most = Math.max(...this.view().teams.map((team) => team.members.length), 0);
    return most <= 6 ? 1 : most <= 16 ? 0.8 : 0.65;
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

  constructor() {
    void this.refresh();
    const timer = setInterval(() => void this.refresh(), addressRefreshMs);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private link(page: 'team' | 'referee'): string | null {
    const site = this.site();
    return site ? `${site}/${page}/${this.view().id}` : null;
  }

  private async refresh(): Promise<void> {
    try {
      this.site.set((await this.api.get<SiteAddressResponse>('/api/site-address')).url);
    } catch {
      // The live connection shows that the server is gone; the next refresh tries again
    }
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
      length: minutes(game ? game.matchSeconds : item.breakSeconds!, this.i18n),
      isBreak: !game,
    };
  }
}
