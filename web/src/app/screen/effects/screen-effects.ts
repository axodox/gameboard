import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  InjectionToken,
  input,
  signal,
} from '@angular/core';
import { EventView } from '../../core/api/models';
import { LiveConnection } from '../../core/live/live-connection';
import { HudStage } from '../../shared/hud-stage/hud-stage';
import { ScreenKind } from '../screen-state';
import { AmbientGradient, ambientSides } from './ambient-gradient';
import { EffectAvatars } from './effect-avatars';
import { EffectsEngine } from './effects-engine';
import { EffectsSettings } from './effects-settings';
import { Emitter } from './emitter';
import {
  createRenderer,
  EffectsRenderer,
  RendererFactory,
  RendererKind,
  rendererKinds,
} from './renderer';
import { effectSides, ScoreFeed } from './scene';

/** The browser's animation frames; manual ones in the tests. */
export interface AnimationFrames {
  request(callback: FrameRequestCallback): number;
  cancel(handle: number): void;
}

export const ANIMATION_FRAMES = new InjectionToken<AnimationFrames>('ANIMATION_FRAMES', {
  providedIn: 'root',
  factory: () => {
    const window = inject(DOCUMENT).defaultView!;
    return {
      request: (callback) => window.requestAnimationFrame(callback),
      cancel: (handle) => window.cancelAnimationFrame(handle),
    };
  },
});

/** Makes the renderer of the effects; a fake one in the tests. */
export const EFFECTS_RENDERER = new InjectionToken<RendererFactory>('EFFECTS_RENDERER', {
  providedIn: 'root',
  factory: () => createRenderer,
});

/** The kinds of renderer to try once `kind` can no longer draw. */
const after = (kind: RendererKind) => rendererKinds.slice(rendererKinds.indexOf(kind) + 1);

/** How often the count of live particles is written on the element (frames), for the end to end tests. */
const countEvery = 30;

/**
 * The effects of the big screen (see "Scoreboard visual effects" in design.md): a canvas behind the screen for the
 * flames, embers and ash of the teams' sides, and a transparent one in front of it (letting every tap through) for
 * the burning avatars, the spy fog and the flames reaching onto the screen. They are drawn with WebGPU, WebGL 2 or a
 * 2D canvas (without the front layer), whichever the browser has first (`EffectsSettings`); when the GPU is lost
 * (a driver reset) the next kind takes over. Every frame they follow the screen and the event: the teams' heat on the
 * scoreboard, its score events, and where the avatars are.
 *
 * When no renderer works (or every kind was lost) and when the device switched the effects off, the screen is not
 * left still: a calm gradient in the teams' colors drifts behind it instead (`AmbientGradient`, CSS only). Nothing
 * else waits for the effects, so the screens, their animations and the sounds are the same either way.
 *
 * The element says which renderer draws (`data-renderer`: `webgpu`, `webgl2`, `2d`, `off` or `none`) and how many
 * particles are alive (`data-particles`).
 */
@Component({
  selector: 'app-screen-effects',
  imports: [AmbientGradient],
  template: `
    @if (calm()) {
      <app-ambient-gradient [left]="ambient()[0]" [right]="ambient()[1]" />
    }
  `,
  styles: ':host { display: contents; }',
  host: { 'aria-hidden': 'true', '[attr.data-renderer]': 'renderer()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScreenEffects {
  readonly view = input<EventView | null>(null);
  readonly kind = input<ScreenKind | null>(null);

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly live = inject(LiveConnection);
  private readonly hud = inject(HudStage);
  private readonly avatars = inject(EffectAvatars);
  private readonly settings = inject(EffectsSettings);
  private readonly frames = inject(ANIMATION_FRAMES);
  private readonly createRenderer = inject(EFFECTS_RENDERER);
  private readonly feed = new ScoreFeed();

  /** The kind of renderer drawing; `off` by the setting, `none` when the browser has none. */
  protected readonly renderer = signal<RendererKind | 'off' | 'none' | null>(null);
  /** No particles are drawn: the gradient stands in for them. */
  protected readonly calm = computed(() => this.renderer() === 'off' || this.renderer() === 'none');
  protected readonly ambient = computed(() => ambientSides(this.kind(), this.view()));
  private current: EffectsRenderer | null = null;
  private engine: EffectsEngine | null = null;
  private handle: number | null = null;
  private count = 0;
  private destroyed = false;

  constructor() {
    afterNextRender(() => void this.start(this.settings.kinds));
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.stop();
    });
  }

  private async start(kinds: readonly RendererKind[]): Promise<void> {
    const quality = this.settings.quality;
    if (quality === 'off') {
      console.info('Effects: switched off on this device (?effects=off), a gradient is shown instead.');
      this.renderer.set('off');
      return;
    }
    let made: EffectsRenderer | null = null;
    // The kinds whose GPU was lost while the renderer was being made (it may still have been made)
    const lostEarly = new Set<RendererKind>();
    made = await this.createRenderer(this.host, {
      quality,
      kinds,
      lost: (kind) => {
        if (made) this.lost(made, kind);
        else lostEarly.add(kind);
      },
    });
    if (this.destroyed) {
      made?.destroy();
      return;
    }
    if (made && lostEarly.has(made.kind)) {
      made.destroy();
      return this.start(after(made.kind));
    }
    this.renderer.set(made?.kind ?? 'none');
    if (!made) {
      console.warn('Effects: no renderer works in this browser, a gradient is shown instead.');
      return;
    }
    this.current = made;
    this.engine = new EffectsEngine(made, new Emitter(Math.random), quality);
    this.handle = this.frames.request(this.frame);
  }

  /**
   * The GPU of a kind was lost: when it is the one of the drawing renderer, the next kind takes over (a renderer
   * already replaced, or a kind which failed before, cannot take the new one down).
   */
  private lost(renderer: EffectsRenderer, kind: RendererKind): void {
    if (renderer !== this.current || renderer.kind !== kind) return;
    this.stop();
    void this.start(after(kind));
  }

  private stop(): void {
    if (this.handle !== null) this.frames.cancel(this.handle);
    this.handle = null;
    this.current?.destroy();
    this.current = null;
    this.engine = null;
  }

  private readonly frame = (timestamp: number): void => {
    this.handle = this.frames.request(this.frame);
    const view = this.view();
    const kind = this.kind();
    const now = this.live.serverNow();
    const scale = this.hud.scale();
    const { width, height } = this.hud.size();
    const engine = this.engine!;
    engine.frame(timestamp, {
      width,
      height,
      windowWidth: width * scale,
      windowHeight: height * scale,
      sides: view && kind ? effectSides(kind, view, now) : [],
      live: kind === 'scoreboard',
      scores: this.feed.take(kind, view, now),
      avatars: this.avatars.read(scale),
    });
    if (++this.count % countEvery === 0)
      this.host.dataset['particles'] = String(engine.particles());
  };
}
