import { largeScores } from './heat';
import { Kind, Rgb, smoothstep, Spawn } from './particles';
import { ScoreFx, SideFx } from './scene';

/** An avatar on the screen, where the effects burn it. */
export interface AvatarFx {
  /** The member's id: score events of the member flare it. */
  readonly key: string;
  /** The center and the radius of its ring, in reference px. */
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly color: Rgb;
  /** How strongly it burns, 0 to 1 (the member's score against the best of the match). */
  readonly heat: number;
  /** Flames and sparks; otherwise only the pulsing halo (the event start). */
  readonly burning: boolean;
  /** A spy burns dimmed, under a drifting fog. */
  readonly spy: boolean;
  /** A short flare after the member scored, from 1 down to 0. */
  readonly flare: number;
}

/** What the effects show in a frame. */
export interface EmitFrame {
  /** Seconds since the effects started, and since the last frame. */
  readonly now: number;
  readonly dt: number;
  /** The screen in reference px. */
  readonly width: number;
  readonly height: number;
  /** The teams' sides, left then right (none while there is no event). */
  readonly sides: readonly SideFx[];
  /** The scoreboard of a running match: flames reach onto the screen when a team is on fire. */
  readonly live: boolean;
  /** The score events which arrived since the last frame. */
  readonly scores: readonly ScoreFx[];
  readonly avatars: readonly AvatarFx[];
  /** How much of the usual amount of particles to spawn (the quality and the speed of the device). */
  readonly budget: number;
}

/** Where particles go: a layer of the renderer. */
export interface EmitTarget {
  emit(now: number, particle: Spawn): boolean;
}

/** The flames of a typical score's burst; a larger score's grow on a logarithmic scale, up to `maxBurst`. */
const burstFlames = 24;
const maxBurst = 80;
/** How long a large score keeps the flames in front of the screen up (s). */
const surgeSeconds = 4;
/** The heat from which flames reach onto the screen. */
const onFire = 0.85;
/** The fog around a spy. */
const fogColor: Rgb = [0.84, 0.87, 0.93];
/** The ring of an avatar on the reference screen (px): sizes of its flames are relative to it. */
const ringRadius = 38;

const scaled = ([r, g, b]: Rgb, amount: number): Rgb => [r * amount, g * amount, b * amount];

/**
 * The area of a member around its ring, in ring radii from the ring's center: the ring with its licks, the score pill,
 * the name and the role tags below (see `ScreenMember`).
 */
const memberArea = { side: 1.4, top: 1.1, bottom: 2.6 };
/** An area which covers nothing. */
const nowhere = [-1e5, -1e5, -1e5, -1e5];

/**
 * The areas the flame tongues in front keep clear of (`FrameUniforms.clear`): the members of each side of the screen
 * (left and right of its center), so the tongues rising at the outer edges do not wash out their names and scores.
 */
export function clearAreas(avatars: readonly AvatarFx[], width: number): Float32Array<ArrayBuffer> {
  const areas = [[...nowhere], [...nowhere]];
  const seen = [false, false];
  for (const { x, y, radius } of avatars) {
    const side = x < width / 2 ? 0 : 1;
    const edges = [
      x - radius * memberArea.side,
      y - radius * memberArea.top,
      x + radius * memberArea.side,
      y + radius * memberArea.bottom,
    ];
    const area = areas[side];
    areas[side] = seen[side]
      ? edges.map((edge, i) => (i < 2 ? Math.min(edge, area[i]) : Math.max(edge, area[i])))
      : edges;
    seen[side] = true;
  }
  return new Float32Array(areas.flat());
}

/** A number from 0 to 1 for a text, which stays the same for it (the phase of a halo's pulse). */
function stableSeed(text: string): number {
  let hash = 7;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return hash / 9973;
}

/**
 * Turns what the screen shows into particles (see "Scoreboard visual effects" in design.md):
 *
 * - Each side emits a continuous stream following its heat: a hot team large flames and many fast embers, a cooling
 *   one fewer, slower embers, and at last mostly drifting ash. Particles fly diagonally upwards towards the center.
 * - Each score event adds a burst of flames and embers on its team's side, a penalty a small puff of ash; a large
 *   score (or a team close to full heat) sends flame tongues up in front of the screen, at the outer edges, away from
 *   the clock and the scores. They fade out over the members (`clearAreas`), so their names and scores stay readable.
 * - Avatars get a pulsing halo, burning ones flame tongues licking up from the upper half of the ring and a few
 *   sparks (stronger with their heat, flaring when the member scores), spies a drifting fog.
 *
 * Rates are per second and spawn the same amount at any frame rate (the fractions are carried to the next frame).
 */
export class Emitter {
  private readonly carry = new Map<string, number>();
  private readonly surges = [0, 0];

  constructor(private readonly random: () => number) {}

  /** Spawns the particles of a frame; answers the halos of the avatars (drawn in front, every frame). */
  run(frame: EmitFrame, back: EmitTarget, front: EmitTarget | null): Spawn[] {
    frame.sides.forEach((side, index) => {
      this.stream(frame, back, side, index);
      this.flamesInFront(frame, front, side, index);
    });
    for (const score of frame.scores) this.burst(frame, back, frame.sides[score.side], score);
    return front ? frame.avatars.map((avatar) => this.avatar(frame, front, avatar)) : [];
  }

  /** How many particles a rate (per second) spawns this frame. */
  private count(key: string, rate: number, frame: EmitFrame): number {
    const amount = (this.carry.get(key) ?? 0) + rate * frame.budget * frame.dt;
    const whole = Math.floor(amount);
    this.carry.set(key, amount - whole);
    return whole;
  }

  /** A random number from `from` to `to`. */
  private between(from: number, to: number): number {
    return from + (to - from) * this.random();
  }

  /** A position across a side, from its outer edge (`from` and `to` are fractions of the width). */
  private across(frame: EmitFrame, index: number, from: number, to: number): number {
    const x = this.between(from, to) * frame.width;
    return index === 0 ? x : frame.width - x;
  }

  private stream(frame: EmitFrame, back: EmitTarget, side: SideFx, index: number): void {
    const { heat } = side;
    const dir = index === 0 ? 1 : -1;
    const speed = 0.6 + 0.7 * heat;
    const { height: h, now } = frame;
    for (let i = this.count(`flame${index}`, 80 * heat ** 1.5, frame); i > 0; i--) {
      back.emit(now, {
        kind: Kind.flame,
        x: this.across(frame, index, 0, 0.38),
        y: h * this.between(0.88, 1.08),
        vx: dir * this.between(50, 140) * speed,
        vy: -this.between(170, 320) * speed,
        life: this.between(0.9, 1.6),
        size: this.between(34, 74) * (0.7 + 0.5 * heat),
        color: side.color,
        seed: this.random(),
      });
    }
    for (let i = this.count(`ember${index}`, 3 + 55 * heat, frame); i > 0; i--) {
      back.emit(now, {
        kind: Kind.ember,
        x: this.across(frame, index, 0, 0.4),
        y: h * this.between(0.6, 1.05),
        vx: dir * this.between(40, 120) * speed,
        vy: -this.between(110, 260) * speed,
        life: this.between(4, 8) / speed,
        size: this.between(2.2, 5.4),
        color: side.color,
        seed: this.random(),
      });
    }
    for (let i = this.count(`ash${index}`, 1.2 + 6 * (1 - heat), frame); i > 0; i--) {
      back.emit(now, {
        kind: Kind.ash,
        x: this.across(frame, index, 0, 0.42),
        y: h * this.between(0.5, 1.05),
        vx: dir * this.between(15, 50),
        vy: -this.between(25, 70),
        life: this.between(9, 15),
        size: this.between(3.5, 8.5),
        color: side.ash,
        seed: this.random(),
      });
    }
  }

  /** A score's burst: flames and embers from a point of the side, or a puff of ash for a penalty. */
  private burst(frame: EmitFrame, back: EmitTarget, side: SideFx, score: ScoreFx): void {
    const { height: h, now } = frame;
    const dir = score.side === 0 ? 1 : -1;
    const x = this.across(frame, score.side, 0.06, 0.3);
    if (score.size < 0) {
      for (let i = 0; i < Math.round(14 * frame.budget); i++) {
        const angle = this.between(0, Math.PI * 2);
        const speed = this.between(30, 110);
        back.emit(now, {
          kind: Kind.ash,
          x,
          y: h * 0.8,
          vx: Math.cos(angle) * speed + dir * 20,
          vy: Math.sin(angle) * speed - 30,
          life: this.between(3, 5),
          size: this.between(4, 8),
          color: side.ash,
          seed: this.random(),
        });
      }
      return;
    }
    if (score.size >= largeScores) this.surges[score.side] = 1;
    // Big objectives are spectacular, without flooding the screen
    const size = Math.min(maxBurst, burstFlames * (1 + Math.log2(Math.max(1, score.size))));
    const flames = Math.round(size * frame.budget);
    for (let i = 0; i < flames; i++) {
      back.emit(now, {
        kind: Kind.flame,
        x: x + this.between(-60, 60),
        y: h * this.between(0.95, 1.05),
        vx: dir * this.between(60, 200),
        vy: -this.between(260, 520),
        life: this.between(0.8, 1.4),
        size: this.between(40, 85),
        color: side.color,
        seed: this.random(),
      });
    }
    for (let i = 0; i < flames * 2; i++) {
      back.emit(now, {
        kind: Kind.ember,
        x: x + this.between(-100, 100),
        y: h * this.between(0.85, 1.02),
        vx: dir * this.between(40, 240),
        vy: -this.between(200, 520),
        life: this.between(2.5, 5),
        size: this.between(2.5, 5.5),
        color: side.color,
        seed: this.random(),
      });
    }
  }

  /**
   * Flame tongues rising from the bottom of a side in front of the screen, while its team is close to full heat or
   * for a few seconds after a large score: at the outer edges, below the scores, clear of the clock in the middle. The
   * shaders fade them out over the members (`clearAreas`).
   */
  private flamesInFront(
    frame: EmitFrame,
    front: EmitTarget | null,
    side: SideFx,
    index: number,
  ): void {
    this.surges[index] = frame.live ? Math.max(0, this.surges[index] - frame.dt / surgeSeconds) : 0;
    if (!front || !frame.live) return;
    const strength = Math.max(smoothstep(onFire, 1, side.heat), this.surges[index]);
    const dir = index === 0 ? 1 : -1;
    for (let i = this.count(`tongue${index}`, 30 * strength, frame); i > 0; i--) {
      front.emit(frame.now, {
        kind: Kind.tongue,
        x: this.across(frame, index, 0, 0.26),
        y: frame.height + 30,
        vx: dir * this.between(10, 50),
        vy: -this.between(250, 410),
        life: this.between(1, 1.5),
        size: this.between(130, 240),
        color: side.color,
        seed: this.random(),
      });
    }
  }

  /** The halo of an avatar (answered), and the flames, sparks and fog of a burning one. */
  private avatar(frame: EmitFrame, front: EmitTarget, avatar: AvatarFx): Spawn {
    const { now } = frame;
    const { x, y, radius, color, heat, flare, spy } = avatar;
    const dim = spy ? 0.5 : 1;
    const glow = avatar.burning ? (0.35 + 0.65 * heat) * dim + 0.6 * flare : 0.45;
    if (avatar.burning) {
      const key = avatar.key;
      for (
        let i = this.count(`lick ${key}`, (12 + 36 * heat + 60 * flare) * dim, frame);
        i > 0;
        i--
      ) {
        // The upper half of the ring: y grows downwards, so its angles are from π to 2π
        const angle = Math.PI * this.between(1.03, 1.97);
        const top = Math.abs(Math.sin(angle));
        front.emit(now, {
          kind: Kind.lick,
          x: x + radius * Math.cos(angle),
          y: y + radius * Math.sin(angle) * 0.92,
          vx: Math.cos(angle) * 10,
          vy: -this.between(20, 50),
          life: this.between(0.45, 0.85),
          size: radius * (0.32 + 0.3 * heat + 0.25 * flare) * (0.55 + 0.45 * top) * (spy ? 0.8 : 1),
          color,
          seed: this.random(),
        });
      }
      for (
        let i = this.count(`spark ${key}`, (0.4 + 2.5 * heat + 10 * flare) * dim, frame);
        i > 0;
        i--
      ) {
        front.emit(now, {
          kind: Kind.spark,
          x: x + this.between(-0.7, 0.7) * radius,
          y: y - radius * this.between(0.4, 0.8),
          vx: this.between(-20, 20),
          vy: -this.between(45, 90),
          life: this.between(1.4, 2.8),
          size: this.between(1.2, 2.8) * (radius / ringRadius),
          color,
          seed: this.random(),
        });
      }
      for (let i = spy ? this.count(`fog ${key}`, 0.8, frame) : 0; i > 0; i--) {
        front.emit(now, {
          kind: Kind.fog,
          x: x + this.between(-1, 1) * radius,
          y: y + this.between(-0.6, 1) * radius,
          vx: this.between(-8, 8),
          vy: this.between(-4, 4),
          life: this.between(4, 6.5),
          size: radius * this.between(1, 1.6),
          color: fogColor,
          seed: this.random(),
        });
      }
    }
    return {
      kind: Kind.halo,
      x,
      y,
      vx: 0,
      vy: 0,
      life: 1e6,
      size: radius * 1.75,
      color: scaled(color, glow),
      seed: stableSeed(avatar.key),
    };
  }
}
