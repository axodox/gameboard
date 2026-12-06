/*
 * The particles of the big screen's effects, as the GPU sees them. The state of every particle lives on the GPU (or,
 * for the 2D fallback, in an array on the CPU) and is moved there each frame; the CPU only writes the particles it
 * spawns into free slots of the layer's buffer, and the halos of the avatars into the reserved slots at its start.
 */

/**
 * The floats of a particle, in this order: position (x, y), velocity (vx, vy), age, life, size, kind, color (r, g, b),
 * seed. Positions and sizes are in reference px (the 1920 × 1080 layout of the HUD, y down), times in seconds.
 */
export const stride = 12;

/** What a particle is, which decides how it moves and how it is drawn (see `motion` and the shaders). */
export const Kind = {
  /** A flame of a team's stream or burst, rising from the bottom of its side (additive). */
  flame: 0,
  /** A glowing ember with a short motion trail, blown by the wind (additive). */
  ember: 1,
  /** A grey ash flake which tumbles and slowly fades (blended). */
  ash: 2,
  /** A small flame tongue licking upwards from an avatar's ring (additive). */
  lick: 3,
  /** A spark drifting up from a burning avatar (additive). */
  spark: 4,
  /** A puff of the fog around a spy's avatar (blended). */
  fog: 5,
  /** The pulsing glow around an avatar's ring, rewritten every frame (additive, does not move). */
  halo: 6,
  /** A large flame tongue rising in front of the panels when a team is on fire (additive). */
  tongue: 7,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

/**
 * How each kind moves, by `Kind`: the rising force (px/s²), the drag (1/s) and how fast it takes the speed of the
 * wind (1/s). The wind is the same for every kind: a slowly changing noise field blowing diagonally upwards towards
 * the center of the screen (see the shaders and `simulate.ts`).
 */
export const motion: readonly (readonly [rise: number, drag: number, wind: number])[] = [
  [150, 0.9, 0.35], // flame
  [18, 0.25, 0.9], // ember
  [0, 0.3, 1.1], // ash
  [70, 1.6, 0], // lick
  [24, 0.5, 0.2], // spark
  [0, 0.4, 0.05], // fog
  [0, 0, 0], // halo
  [230, 0.9, 0.08], // tongue
];

/** The motion table as the shaders take it: a vec4 per kind (rise, drag, wind, 0). */
export function motionTable(): Float32Array<ArrayBuffer> {
  return new Float32Array(motion.flatMap(([rise, drag, wind]) => [rise, drag, wind, 0]));
}

/** `smoothstep` of the shaders: 0 below `from`, 1 above `to`, a smooth curve between. */
export function smoothstep(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** A color with channels from 0 to 1. */
export type Rgb = readonly [number, number, number];

/** A `#RRGGBB` color as `Rgb`. */
export function rgb(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

/** A color mixed with white: 0 keeps it, 1 is white. */
export function lightRgb([r, g, b]: Rgb, amount: number): Rgb {
  return [r + (1 - r) * amount, g + (1 - g) * amount, b + (1 - b) * amount];
}

/** A particle to spawn. */
export interface Spawn {
  readonly kind: Kind;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly life: number;
  readonly size: number;
  readonly color: Rgb;
  readonly seed: number;
}

/** Writes a particle into `target` at `slot`, with the age 0. */
export function writeParticle(target: Float32Array, slot: number, p: Spawn, age = 0): void {
  const at = slot * stride;
  target[at] = p.x;
  target[at + 1] = p.y;
  target[at + 2] = p.vx;
  target[at + 3] = p.vy;
  target[at + 4] = age;
  target[at + 5] = p.life;
  target[at + 6] = p.size;
  target[at + 7] = p.kind;
  target[at + 8] = p.color[0];
  target[at + 9] = p.color[1];
  target[at + 10] = p.color[2];
  target[at + 11] = p.seed;
}

/** How many slots `allocate` looks at for a free one before it gives up (the budget is used up). */
const scanSlots = 32;

/**
 * The slots of a layer's particle buffer: the first `reserved` ones are the halos', the others are given out in turn,
 * so the slot after the last one given out holds the oldest particle. A slot is free once its particle died; when the
 * slots near the turn are all still alive, the layer has reached its budget and the particle is not spawned (rather
 * than cutting off a live one).
 */
export class ParticlePool {
  private readonly deaths: Float64Array;
  private cursor: number;

  constructor(
    readonly capacity: number,
    readonly reserved: number,
  ) {
    this.deaths = new Float64Array(capacity);
    this.cursor = reserved;
  }

  /** A slot for a particle which lives until `death`, -1 when none is free at `now` (seconds). */
  allocate(now: number, death: number): number {
    for (let i = 0; i < scanSlots; i++) {
      const slot = this.cursor;
      this.cursor = slot + 1 === this.capacity ? this.reserved : slot + 1;
      if (this.deaths[slot] <= now) {
        this.deaths[slot] = death;
        return slot;
      }
    }
    return -1;
  }

  /** The particles alive at `now`. */
  live(now: number): number {
    let count = 0;
    for (let slot = this.reserved; slot < this.capacity; slot++) {
      if (this.deaths[slot] > now) count++;
    }
    return count;
  }
}

/** The uniforms of a frame. */
export interface FrameUniforms {
  /** Seconds since the last frame. */
  readonly dt: number;
  /** Seconds since the effects started (animates the noise). */
  readonly time: number;
  /** The size of the screen in reference px. */
  readonly width: number;
  readonly height: number;
  /**
   * Where the flame tongues in front fade out, so the members' names and scores stay readable (`clearAreas`): two
   * rectangles, each its left, top, right and bottom edge in reference px.
   */
  readonly clear: Float32Array<ArrayBuffer>;
}

/**
 * A layer's renderer (WebGPU, WebGL 2 or the 2D canvas): it keeps the particles, moves them each frame and draws
 * them on its canvas.
 */
export interface LayerBackend {
  /** Writes particles into the buffer from `slot` on (`data` holds whole particles). */
  write(slot: number, data: Float32Array<ArrayBuffer>): void;
  /** Moves the particles by `dt`, then draws them. */
  frame(uniforms: FrameUniforms): void;
  /** The canvas's size in device px. */
  resize(width: number, height: number): void;
  destroy(): void;
}

/**
 * A layer of the effects (the canvas behind the screen or the one in front of it): the slots of its particles and the
 * ones spawned this frame, which go to its backend in runs of neighboring slots before the frame is drawn.
 */
export class ParticleLayer {
  readonly pool: ParticlePool;
  private readonly staged: Float32Array<ArrayBuffer>;
  private readonly slots: number[] = [];

  constructor(
    readonly backend: LayerBackend,
    capacity: number,
    /** Slots kept for the halos of the avatars (the front layer). */
    readonly haloSlots = 0,
  ) {
    this.pool = new ParticlePool(capacity, haloSlots);
    this.staged = new Float32Array(capacity * stride);
  }

  /** Spawns a particle at `now` (seconds); false when the layer's budget is used up. */
  emit(now: number, particle: Spawn): boolean {
    const slot = this.pool.allocate(now, now + particle.life);
    if (slot < 0) return false;
    writeParticle(this.staged, slot, particle);
    this.slots.push(slot);
    return true;
  }

  /**
   * The halos of this frame (at most `haloSlots`, the others are left out). They are written every frame, so they
   * follow their avatars; the unused slots are written as dead.
   */
  halos(halos: readonly Spawn[]): void {
    if (this.haloSlots === 0) return;
    this.staged.fill(0, 0, this.haloSlots * stride);
    halos.slice(0, this.haloSlots).forEach((halo, slot) => writeParticle(this.staged, slot, halo));
    this.backend.write(0, this.staged.subarray(0, this.haloSlots * stride));
  }

  /** Sends the spawned particles to the backend and draws the frame. */
  frame(uniforms: FrameUniforms): void {
    this.slots.sort((a, b) => a - b);
    let start = 0;
    for (let i = 1; i <= this.slots.length; i++) {
      if (i === this.slots.length || this.slots[i] !== this.slots[i - 1] + 1) {
        const first = this.slots[start];
        const count = i - start;
        this.backend.write(first, this.staged.subarray(first * stride, (first + count) * stride));
        start = i;
      }
    }
    this.slots.length = 0;
    this.backend.frame(uniforms);
  }
}
