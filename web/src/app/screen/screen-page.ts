import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { EventView } from '../core/api/models';
import { TranslatePipe } from '../core/i18n/pipes';
import { LiveConnection } from '../core/live/live-connection';
import { serverClock } from '../core/live/server-clock';
import { ConnectionOverlay } from '../shared/connection-overlay/connection-overlay';
import { HudStage } from '../shared/hud-stage/hud-stage';
import { ScreenBreak } from './break/screen-break';
import { EffectAvatars } from './effects/effect-avatars';
import { ScreenEffects } from './effects/screen-effects';
import { EventStart } from './event-start/event-start';
import { JoinLinks } from './join-links/join-links';
import { MatchEnd } from './match-end/match-end';
import { Results } from './results/results';
import { Scoreboard } from './scoreboard/scoreboard';
import { glowStrengths, noTeamColor, screenOf, sideGlow } from './screen-state';
import { ScreenSound } from './screen-sound';

/** Whether a hot seat match is running or still to come, so the screen will play sounds. */
function hotSeatAhead(view: EventView): boolean {
  return view.agenda.some(
    (item) =>
      item.isActive &&
      item.game !== null &&
      item.game.hotSeatSeconds > 0 &&
      ['running', 'ended', 'next', 'upcoming'].includes(item.status),
  );
}

/**
 * The big screen of an event (`/screen/:event`), following the event live in the screen view on the scaled HUD
 * stage: the event start before the first match, the scoreboard while a match runs, the break (also a break in the
 * match, and "Starting soon"), the match end and the final results (see `screenOf`), between the canvases of the
 * effects (`ScreenEffects`). Every screen but the event start (which shows the QR codes) has the join links button in
 * its top right corner (`JoinLinks`). The hot seat sounds need the browser's permission: until the page gets a tap,
 * the scoreboard of a hot seat match asks for one over the screen, the other screens with a small button in the
 * bottom right corner (in the margin below their content, which every screen keeps) while a hot seat match is still
 * to come.
 */
@Component({
  selector: 'app-screen-page',
  imports: [
    HudStage,
    ConnectionOverlay,
    EventStart,
    Scoreboard,
    ScreenBreak,
    MatchEnd,
    Results,
    ScreenEffects,
    JoinLinks,
    NgTemplateOutlet,
    TranslatePipe,
  ],
  providers: [LiveConnection, ScreenSound, EffectAvatars],
  templateUrl: './screen-page.html',
  styleUrl: './screen-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScreenPage {
  /** The event id of the address. */
  readonly event = input.required<string>();

  protected readonly live = inject(LiveConnection);
  protected readonly sound = inject(ScreenSound);
  private readonly now = serverClock();

  protected readonly kind = computed(() => {
    const view = this.live.view();
    return view ? screenOf(view, this.now()) : null;
  });

  /** Each team's color from its side, fading out to the dark center; brighter on the winner's side. */
  protected readonly background = computed(() => {
    const kind = this.kind();
    if (!kind) return 'var(--bg)';
    const view = this.live.view()!;
    const [left, right] = glowStrengths(kind, view);
    return sideGlow(
      view.teams[0]?.color ?? noTeamColor,
      view.teams[1]?.color ?? noTeamColor,
      left,
      right,
    );
  });

  /** "Tap to enable sound": over the scoreboard of a hot seat match, a button on the other screens. */
  protected readonly soundPrompt = computed(() => {
    const view = this.live.view();
    if (!view || !this.sound.blocked() || !hotSeatAhead(view)) return null;
    return this.kind() === 'scoreboard' && view.match!.round !== null ? 'overlay' : 'button';
  });

  constructor() {
    // A new event id (the same screen opened for another event) starts over
    effect(() => {
      const event = this.event();
      untracked(() => this.live.start(event, 'screen'));
    });
  }
}
