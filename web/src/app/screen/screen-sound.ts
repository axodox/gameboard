import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable, InjectionToken, signal } from '@angular/core';

/** Creates the audio context of the big screen; null where the browser has no Web Audio (the screen stays silent). */
export const AUDIO_CONTEXT = new InjectionToken<() => AudioContext | null>('AUDIO_CONTEXT', {
  providedIn: 'root',
  factory: () => () => (typeof AudioContext === 'undefined' ? null : new AudioContext()),
});

/** The partials of the gong (ratio to the base frequency, level), a little inharmonic like a real one. */
const gongPartials: readonly [number, number][] = [
  [1, 0.5],
  [2.02, 0.25],
  [2.76, 0.18],
  [4.13, 0.1],
  [5.4, 0.06],
];
const gongHz = 110;
const gongSeconds = 4;

/**
 * The events which let a page start audio: a mouse button pressed, a finger lifted (a touch only counts when it ends,
 * as it may be a scroll), a key.
 */
const activations = ['pointerdown', 'pointerup', 'keydown'] as const;

/**
 * The sounds of the big screen: the gong of a hot seat switch and the ticks of the clock before it, synthesized with
 * Web Audio (no files to load). Browsers keep a new audio context suspended until the page gets a tap or a click:
 * `blocked` tells the screen to ask for one ("Tap to enable sound"), and any tap, click or key on the page enables it.
 */
@Injectable()
export class ScreenSound {
  private readonly context = inject(AUDIO_CONTEXT)();
  private readonly isBlocked = signal(false);

  /** The browser suspended the audio until the page gets a tap or a click. */
  readonly blocked = this.isBlocked.asReadonly();

  constructor() {
    const context = this.context;
    if (!context) return;
    const update = () => this.isBlocked.set(context.state === 'suspended');
    update();
    context.addEventListener('statechange', update);
    const document = inject(DOCUMENT);
    const enable = () => this.enable();
    for (const type of activations) document.addEventListener(type, enable);
    inject(DestroyRef).onDestroy(() => {
      for (const type of activations) document.removeEventListener(type, enable);
      context.removeEventListener('statechange', update);
      void context.close().catch(() => undefined);
    });
  }

  /** Resumes the audio (from a tap or a click; the browser refuses it otherwise, and it stays blocked). */
  enable(): void {
    if (this.context?.state === 'suspended') void this.context.resume().catch(() => undefined);
  }

  /** The gong of a hot seat switch: a few decaying partials, about four seconds long. */
  gong(): void {
    const context = this.playable();
    if (!context) return;
    const start = context.currentTime;
    const output = context.createGain();
    output.gain.setValueAtTime(0.0001, start);
    output.gain.exponentialRampToValueAtTime(0.7, start + 0.02);
    output.gain.exponentialRampToValueAtTime(0.0001, start + gongSeconds);
    output.connect(context.destination);
    for (const [ratio, level] of gongPartials) {
      const oscillator = context.createOscillator();
      oscillator.frequency.value = gongHz * ratio;
      const gain = context.createGain();
      gain.gain.value = level;
      oscillator.connect(gain).connect(output);
      oscillator.start(start);
      oscillator.stop(start + gongSeconds);
    }
  }

  /** One tick of the clock, `volume` from 0 to 1 (the ticks get louder towards the switch). */
  tick(volume: number): void {
    const context = this.playable();
    if (!context) return;
    const start = context.currentTime;
    const oscillator = context.createOscillator();
    oscillator.type = 'triangle';
    oscillator.frequency.value = 1800;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.5 * volume), start + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.05);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.06);
  }

  /** The context when it can play (nothing is queued while it is blocked: a late gong would be confusing). */
  private playable(): AudioContext | null {
    return this.context?.state === 'running' ? this.context : null;
  }
}

/** What the hot seat cues need of the sounds. */
export interface CueSounds {
  gong(): void;
  tick(volume: number): void;
}

/** The clock ticks during the last seconds of a round. */
export const tickSeconds = 10;

/**
 * A round whose scoreboard closes (a break in the match starts, the time is up) with at most this many seconds left
 * on the screen's countdown ended with it, as the screen's clock is never exactly the server's.
 */
const leaveSeconds = 1;

/**
 * Plays the cues of the hot seat rounds from the countdown of the scoreboard: a tick each second of the last ten,
 * getting louder, and the gong when the round is over (the countdown reaches zero, the next round arrives first, as
 * the clocks of the screen and the server are never exactly the same, or the scoreboard closes at the end of the
 * round). Each cue plays once.
 */
export class RoundCues {
  private round: number | null = null;
  private secondsLeft = 0;
  private lastTick: number | null = null;
  /** The round was seen counting down here, so its end deserves a gong (not a round which was over on load). */
  private running = false;
  private gonged = false;

  constructor(private readonly sounds: CueSounds) {}

  /** The current round (null without a hot seat round) and its seconds left. */
  update(round: number | null, secondsLeft: number): void {
    if (round !== this.round) {
      if (this.round !== null && round !== null && this.running && !this.gonged) this.sounds.gong();
      this.round = round;
      this.lastTick = null;
      this.running = false;
      this.gonged = false;
    }
    this.secondsLeft = secondsLeft;
    if (round === null) return;
    if (secondsLeft > 0) {
      this.running = true;
      const second = Math.ceil(secondsLeft);
      if (second <= tickSeconds && second !== this.lastTick) {
        this.lastTick = second;
        this.sounds.tick((tickSeconds + 1 - second) / tickSeconds);
      }
    } else if (this.running && !this.gonged) {
      this.gonged = true;
      this.sounds.gong();
    }
  }

  /** The scoreboard closes: the gong of a round which was ending (not of one stopped in the middle). */
  leave(): void {
    if (this.running && !this.gonged && this.secondsLeft <= leaveSeconds) {
      this.gonged = true;
      this.sounds.gong();
    }
  }
}
