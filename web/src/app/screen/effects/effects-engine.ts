import { AvatarFx, clearAreas, Emitter } from './emitter';
import { EffectsRenderer, Quality } from './renderer';
import { ScoreFx, SideFx } from './scene';

/** An avatar as the screen shows it; the engine adds its flare. */
export type AvatarState = Omit<AvatarFx, 'flare'>;

/** What the screen shows in a frame, for the effects. */
export interface EngineInput {
  /** The screen in reference px (the 1920 × 1080 layout of the HUD), and the window in CSS px. */
  readonly width: number;
  readonly height: number;
  readonly windowWidth: number;
  readonly windowHeight: number;
  readonly sides: readonly SideFx[];
  readonly live: boolean;
  readonly scores: readonly ScoreFx[];
  readonly avatars: readonly AvatarState[];
}

/** The longest step of a frame (s): after a pause (a hidden tab) the particles do not jump. */
const maxStep = 0.1;
/** How long a member's avatar flares after a score (s). */
const flareSeconds = 1.2;
/** The noise of the shaders loses precision with large times: their clock starts over now and then (s). */
const noisePeriod = 600;
/** Low quality spawns half the particles. */
const qualityBudget: Record<Quality, number> = { high: 1, low: 0.5 };

/** Frames at least this fast (s) are smooth at any refresh rate: 50 fps. */
const smoothFrame = 1 / 50;
/** How fast the baseline of `FrameBudget` drifts up (per second, relative), so it follows a slower display. */
const baselineDrift = 0.02;

/**
 * Keeps the effects smooth on a slow device: when frames take clearly longer than the fastest ones seen (the
 * display's refresh) for 2 seconds, fewer particles are spawned (down to a quarter); after 5 seconds of smooth frames
 * a few more again. The baseline drifts up slowly, so a display whose refresh rate drops (the screen moved from a
 * 144 Hz laptop panel to a 30 Hz TV) becomes the new normal; frames of 50 fps or more are never slow (a 120 Hz panel
 * at 60 Hz does not lose any).
 */
export class FrameBudget {
  /** The share of the usual particles to spawn. */
  scale = 1;
  private average: number | null = null;
  private best = Infinity;
  private slow = 0;
  private smooth = 0;

  /** Counts a frame which took `dt` seconds. */
  add(dt: number): void {
    if (dt <= 0) return;
    this.average = this.average === null ? dt : this.average * 0.9 + dt * 0.1;
    this.best = Math.min(this.average, this.best * (1 + baselineDrift * dt));
    if (this.average > Math.max(smoothFrame, this.best * 1.4)) {
      this.slow += dt;
      this.smooth = 0;
    } else {
      this.smooth += dt;
      this.slow = 0;
    }
    if (this.slow > 2) {
      this.scale = Math.max(0.25, this.scale * 0.8);
      this.slow = 0;
    } else if (this.smooth > 5) {
      this.scale = Math.min(1, this.scale * 1.1);
      this.smooth = 0;
    }
  }
}

/**
 * Runs the effects frame by frame: it steps the time, flares the avatars of members who scored, spawns the frame's
 * particles (`Emitter`) on the renderer's layers and draws them.
 */
export class EffectsEngine {
  readonly budget = new FrameBudget();
  private last: number | null = null;
  private time = 0;
  private size = '';
  /** When each member last scored (engine time, s). */
  private readonly flares = new Map<string, number>();

  constructor(
    private readonly renderer: EffectsRenderer,
    private readonly emitter: Emitter,
    private readonly quality: Quality,
  ) {}

  /** Draws the frame of `timestamp` (ms, from `requestAnimationFrame`). */
  frame(timestamp: number, input: EngineInput): void {
    const dt = this.last === null ? 0 : Math.min(maxStep, (timestamp - this.last) / 1000);
    this.last = timestamp;
    this.time += dt;
    this.budget.add(dt);
    const size = `${input.windowWidth}×${input.windowHeight}`;
    if (size !== this.size) {
      this.size = size;
      this.renderer.resize(input.windowWidth, input.windowHeight);
    }
    for (const score of input.scores) {
      if (score.memberId && score.size > 0) this.flares.set(score.memberId, this.time);
    }
    const avatars = input.avatars.map((avatar) => {
      const scored = this.flares.get(avatar.key);
      const flare = scored === undefined ? 0 : Math.max(0, 1 - (this.time - scored) / flareSeconds);
      return { ...avatar, flare };
    });
    const { back, front } = this.renderer;
    const halos = this.emitter.run(
      {
        now: this.time,
        dt,
        width: input.width,
        height: input.height,
        sides: input.sides,
        live: input.live,
        scores: input.scores,
        avatars,
        budget: this.budget.scale * qualityBudget[this.quality],
      },
      back,
      front,
    );
    front?.halos(halos);
    const uniforms = {
      dt,
      time: this.time % noisePeriod,
      width: input.width,
      height: input.height,
      clear: clearAreas(avatars, input.width),
    };
    back.frame(uniforms);
    front?.frame(uniforms);
  }

  /** The particles alive on both layers. */
  particles(): number {
    const { back, front } = this.renderer;
    return back.pool.live(this.time) + (front?.pool.live(this.time) ?? 0);
  }
}
