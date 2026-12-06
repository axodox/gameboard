import { AvatarFx, clearAreas, EmitFrame, Emitter, EmitTarget } from './emitter';
import { Kind, Rgb, Spawn } from './particles';
import { ScoreFx, SideFx } from './scene';

/** A layer which keeps what is spawned on it. */
class Target implements EmitTarget {
  readonly spawned: Spawn[] = [];

  emit(_: number, particle: Spawn): boolean {
    this.spawned.push(particle);
    return true;
  }

  count(kind: Kind): number {
    return this.of(kind).length;
  }

  of(kind: Kind): Spawn[] {
    return this.spawned.filter((p) => p.kind === kind);
  }
}

describe('Emitter', () => {
  const orange: Rgb = [1, 0.54, 0.24];
  const blue: Rgb = [0.24, 0.65, 1];
  const ash: Rgb = [0.5, 0.5, 0.5];
  const side = (color: Rgb, heat: number): SideFx => ({ color, ash, heat });
  const frame = (overrides: Partial<EmitFrame> = {}): EmitFrame => ({
    now: 10,
    dt: 1,
    width: 1920,
    height: 1080,
    sides: [side(orange, 0), side(blue, 0)],
    live: false,
    scores: [],
    avatars: [],
    budget: 1,
    ...overrides,
  });
  const avatar = (overrides: Partial<AvatarFx> = {}): AvatarFx => ({
    key: 'm1',
    x: 200,
    y: 800,
    radius: 38,
    color: orange,
    heat: 0,
    burning: true,
    spy: false,
    flare: 0,
    ...overrides,
  });

  let emitter: Emitter;
  let back: Target;
  let front: Target;

  beforeEach(() => {
    emitter = new Emitter(() => 0.5);
    back = new Target();
    front = new Target();
  });

  it('streams mostly ash and a few embers from a cold side', () => {
    emitter.run(frame({ sides: [side(orange, 0)] }), back, front);
    expect([back.count(Kind.flame), back.count(Kind.ember), back.count(Kind.ash)]).toEqual([
      0, 3, 7,
    ]);
    expect(back.of(Kind.ash)[0].color).toBe(ash);
    expect(front.spawned).toEqual([]);
  });

  it('streams large flames and many fast embers from a hot side, diagonally towards the center', () => {
    emitter.run(frame({ sides: [side(orange, 1), side(blue, 1)] }), back, front);
    expect([back.count(Kind.flame), back.count(Kind.ember), back.count(Kind.ash)]).toEqual([
      160, 116, 2,
    ]);
    const [left, right] = [back.spawned[0], back.spawned.find((p) => p.color === blue)!];
    expect(left.x).toBeLessThan(1920 * 0.4);
    expect(left.vx).toBeGreaterThan(0);
    expect(right.x).toBeGreaterThan(1920 * 0.6);
    expect(right.vx).toBeLessThan(0);
    expect(left.vy).toBeLessThan(0);
    // Not on the scoreboard: no flames in front
    expect(front.spawned).toEqual([]);
  });

  it('spawns the same amount at any frame rate, and less on a smaller budget', () => {
    for (let i = 0; i < 4; i++)
      emitter.run(frame({ dt: 0.25, sides: [side(orange, 0)] }), back, null);
    expect(back.count(Kind.ember)).toBe(3);
    const half = new Target();
    new Emitter(() => 0.5).run(frame({ sides: [side(orange, 1)], budget: 0.5 }), half, null);
    expect(half.count(Kind.flame)).toBe(40);
  });

  it('bursts flames and embers for a score, a puff of ash for a penalty', () => {
    const score = (size: number, index = 0): ScoreFx => ({ side: index, memberId: null, size });
    emitter.run(frame({ dt: 0, scores: [score(1), score(0.5)] }), back, front);
    expect([back.count(Kind.flame), back.count(Kind.ember)]).toEqual([48, 96]);
    expect(back.spawned[0].color).toBe(orange);

    const penalty = new Target();
    emitter.run(frame({ dt: 0, scores: [score(-2, 1)] }), penalty, front);
    expect(penalty.spawned.map((p) => p.kind)).toEqual(new Array(14).fill(Kind.ash));
    expect(penalty.spawned[0].x).toBeGreaterThan(1920 * 0.6);

    // The burst grows on a logarithmic scale: 2 typical scores give twice the flames, 20 not more than 80
    const larger = new Target();
    emitter.run(frame({ dt: 0, scores: [score(4, 1)], budget: 0.5 }), larger, front);
    expect([larger.count(Kind.flame), larger.count(Kind.ember)]).toEqual([36, 72]);
    const huge = new Target();
    emitter.run(frame({ dt: 0, scores: [score(20, 1)] }), huge, front);
    expect(huge.count(Kind.flame)).toBe(80);
  });

  it('sends flame tongues up in front of the scoreboard while a team is on fire, away from the middle', () => {
    emitter.run(frame({ live: true, sides: [side(orange, 1), side(blue, 0.8)] }), back, front);
    const tongues = front.of(Kind.tongue);
    expect(tongues).toHaveLength(30);
    expect(tongues.every((p) => p.color === orange && p.x < 1920 * 0.3 && p.y > 1080)).toBe(true);
  });

  it('keeps the flames in front up for a few seconds after a large score', () => {
    const large: ScoreFx = { side: 1, memberId: null, size: 20 };
    emitter.run(frame({ live: true, dt: 0, scores: [large] }), back, front);
    emitter.run(frame({ live: true, dt: 1 }), back, front);
    // Three quarters of the strength is left after a second
    expect(front.count(Kind.tongue)).toBe(22);
    expect(front.spawned[0].color).toBe(blue);
    front.spawned.length = 0;
    emitter.run(frame({ live: true, dt: 3 }), back, front);
    expect(front.count(Kind.tongue)).toBe(0);
    // Leaving the scoreboard ends them at once
    emitter.run(frame({ live: true, dt: 0, scores: [large] }), back, front);
    emitter.run(frame({ live: false, dt: 1 }), back, front);
    emitter.run(frame({ live: true, dt: 1 }), back, front);
    expect(front.count(Kind.tongue)).toBe(0);
  });

  it('burns the avatars: flames from the upper half of the ring, sparks and a halo', () => {
    const halos = emitter.run(frame({ sides: [], avatars: [avatar({ heat: 1 })] }), back, front);
    expect(back.spawned).toEqual([]);
    expect(front.count(Kind.lick)).toBe(48);
    expect(front.count(Kind.spark)).toBe(2);
    expect(front.count(Kind.fog)).toBe(0);
    const lick = front.of(Kind.lick)[0];
    expect(lick.y).toBeLessThan(800);
    expect(lick.x).toBeCloseTo(200, 6);
    expect(halos).toEqual([
      expect.objectContaining({ kind: Kind.halo, x: 200, y: 800, size: 38 * 1.75, color: orange }),
    ]);
  });

  it('flares an avatar whose member scored, and dims a spy under its fog', () => {
    const [flared] = emitter.run(
      frame({ sides: [], avatars: [avatar({ flare: 1 })] }),
      back,
      front,
    );
    expect(front.count(Kind.lick)).toBe(72);
    expect(front.count(Kind.spark)).toBe(10);
    expect(flared.color[0]).toBeCloseTo(0.95, 6);

    front.spawned.length = 0;
    const [spy] = emitter.run(
      frame({ sides: [], avatars: [avatar({ key: 'm2', spy: true })] }),
      back,
      front,
    );
    expect(front.count(Kind.lick)).toBe(6);
    expect(front.count(Kind.fog)).toBe(0);
    emitter.run(
      frame({ sides: [], avatars: [avatar({ key: 'm2', spy: true })], dt: 0.25 }),
      back,
      front,
    );
    expect(front.count(Kind.fog)).toBe(1);
    expect(spy.color[0]).toBeCloseTo(0.175, 6);
  });

  it('only lets the avatars of the event start glow, and draws nothing in front without that layer', () => {
    const [halo] = emitter.run(
      frame({ sides: [], avatars: [avatar({ burning: false, key: 'other' })] }),
      back,
      front,
    );
    expect(front.spawned).toEqual([]);
    expect(halo.color[0]).toBeCloseTo(0.45, 6);
    // The seed of the halo's pulse belongs to the member
    const [again] = emitter.run(
      frame({ sides: [], avatars: [avatar({ burning: false, key: 'other' })] }),
      back,
      front,
    );
    expect(again.seed).toBe(halo.seed);
    expect(
      emitter.run(frame({ avatars: [avatar()], live: true, sides: [side(orange, 1)] }), back, null),
    ).toEqual([]);
  });

  it('keeps the flame tongues clear of the members of each side, so their names and scores stay readable', () => {
    const areas = clearAreas(
      [
        avatar({ x: 140, y: 800, radius: 40 }),
        avatar({ x: 380, y: 800, radius: 40 }),
        avatar({ x: 1780, y: 900, radius: 20 }),
      ],
      1920,
    );
    // From the left of the first ring to the right of the last one, from above the rings to below the role tags
    expect([...areas]).toEqual([84, 756, 436, 904, 1752, 878, 1808, 952]);
    // A side without members keeps nothing clear
    const [, , , , left] = clearAreas([avatar({ x: 140, y: 800, radius: 40 })], 1920);
    expect(left).toBeLessThan(-1000);
  });
});
