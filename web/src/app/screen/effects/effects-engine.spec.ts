import { FakeRenderer } from '../../../testing/effects';
import { AvatarState, EffectsEngine, EngineInput, FrameBudget } from './effects-engine';
import { Emitter } from './emitter';
import { Kind } from './particles';

describe('effects engine', () => {
  describe('FrameBudget', () => {
    const run = (budget: FrameBudget, seconds: number, dt: number) => {
      for (let t = 0; t < seconds; t += dt) budget.add(dt);
    };

    it('spawns fewer particles while frames are slow, and more again once they are smooth', () => {
      const budget = new FrameBudget();
      budget.add(0);
      run(budget, 3, 1 / 60);
      expect(budget.scale).toBe(1);
      // Frames take twice as long as the display's refresh
      run(budget, 2.6, 1 / 30);
      expect(budget.scale).toBeCloseTo(0.8, 6);
      run(budget, 13, 1 / 30);
      expect(budget.scale).toBe(0.25);
      run(budget, 5.2, 1 / 60);
      expect(budget.scale).toBeCloseTo(0.275, 6);
      run(budget, 120, 1 / 60);
      expect(budget.scale).toBe(1);
    });

    it('keeps every particle when a 120 Hz display drops to 60 Hz', () => {
      const budget = new FrameBudget();
      run(budget, 10, 1 / 120);
      // The window moved to the 60 Hz TV: frames take twice as long, but they are smooth
      run(budget, 5, 1 / 60);
      expect(budget.scale).toBe(1);
      run(budget, 600, 1 / 60);
      expect(budget.scale).toBe(1);
    });

    it('follows a display whose refresh rate dropped for good, so all the particles come back', () => {
      const budget = new FrameBudget();
      run(budget, 10, 1 / 60);
      // A 4K TV at 30 Hz: at first the frames look slow
      run(budget, 10, 1 / 30);
      expect(budget.scale).toBeLessThan(0.5);
      // Then the slower frames are the display's refresh
      run(budget, 180, 1 / 30);
      expect(budget.scale).toBe(1);
    });
  });

  describe('EffectsEngine', () => {
    let renderer: FakeRenderer;
    let emitter: Emitter;
    let engine: EffectsEngine;

    const avatar: AvatarState = {
      key: 'm1',
      x: 100,
      y: 900,
      radius: 38,
      color: [1, 0.5, 0.2],
      heat: 0.5,
      burning: true,
      spy: false,
    };
    const side = { color: [1, 0, 0], ash: [0.5, 0.5, 0.5], heat: 0 } as const;
    const input = (overrides: Partial<EngineInput> = {}): EngineInput => ({
      width: 1920,
      height: 1080,
      windowWidth: 960,
      windowHeight: 540,
      sides: [],
      live: false,
      scores: [],
      avatars: [avatar],
      ...overrides,
    });

    beforeEach(() => {
      renderer = new FakeRenderer();
      emitter = new Emitter(() => 0.5);
      engine = new EffectsEngine(renderer, emitter, 'high');
    });

    it('sizes the canvases for the window, again when it changes', () => {
      engine.frame(1000, input());
      engine.frame(1016, input());
      engine.frame(1032, input({ windowWidth: 1920, windowHeight: 1080 }));
      expect(renderer.sizes).toEqual([
        [960, 540],
        [1920, 1080],
      ]);
    });

    it('steps the time of the frames, at most a tenth of a second after a pause', () => {
      engine.frame(1000, input());
      engine.frame(1020, input());
      engine.frame(5000, input());
      const steps = renderer.backBackend.frames.map(({ dt, time }) => [dt, time]);
      expect(steps.map(([dt]) => dt)).toEqual([0, 0.02, 0.1]);
      expect(steps[2][1]).toBeCloseTo(0.12, 6);
      expect(renderer.frontBackend.frames).toHaveLength(3);
      expect(renderer.backBackend.frames[0]).toMatchObject({ width: 1920, height: 1080 });
      // The flame tongues keep clear of the members (the avatar on the left side)
      expect([...renderer.frontBackend.frames[0].clear].slice(0, 4)).toEqual(
        [100 - 38 * 1.4, 900 - 38 * 1.1, 100 + 38 * 1.4, 900 + 38 * 2.6].map(Math.fround),
      );
    });

    it('starts the clock of the noise over every ten minutes', () => {
      for (let i = 0; i <= 6001; i++) engine.frame(i * 100, input({ avatars: [] }));
      expect(renderer.backBackend.frames.at(-1)!.time).toBeCloseTo(0.1, 3);
    });

    it('draws the halos of the avatars in front, and flares a member who scored', () => {
      const run = vi.spyOn(emitter, 'run');
      engine.frame(0, input());
      expect(renderer.frontBackend.writes[0]).toMatchObject({ slot: 0 });
      expect(renderer.frontBackend.writes[0].data[7]).toBe(Kind.halo);
      const flare = () => run.mock.lastCall![0].avatars[0].flare;
      expect(flare()).toBe(0);
      // A penalty or a score without a member does not flare
      const scores = [
        { side: 0, memberId: 'm1', size: -2 },
        { side: 0, memberId: null, size: 1 },
      ];
      engine.frame(100, input({ scores, sides: [side, side] }));
      expect(flare()).toBe(0);
      engine.frame(
        200,
        input({
          scores: [{ side: 0, memberId: 'm1', size: 1 }],
          sides: [side, side],
        }),
      );
      expect(flare()).toBe(1);
      for (let t = 300; t <= 800; t += 100) engine.frame(t, input());
      expect(flare()).toBeCloseTo(0.5, 6);
      for (let t = 900; t <= 1600; t += 100) engine.frame(t, input());
      expect(flare()).toBe(0);
      expect(run.mock.lastCall![0].budget).toBe(1);
    });

    it('spawns half the particles on low quality, and counts the live ones', () => {
      const low = new EffectsEngine(renderer, emitter, 'low');
      const run = vi.spyOn(emitter, 'run');
      low.frame(0, input());
      expect(run.mock.lastCall![0].budget).toBe(0.5);
      low.frame(1000, input({ sides: [{ ...side, heat: 1 }] }));
      expect(low.particles()).toBeGreaterThan(5);
    });

    it('draws only behind the screen on the 2D canvas', () => {
      const flat = new FakeRenderer('2d');
      const engine2d = new EffectsEngine(flat, emitter, 'high');
      engine2d.frame(0, input());
      expect(flat.backBackend.frames).toHaveLength(1);
      expect(flat.frontBackend.frames).toHaveLength(0);
      expect(engine2d.particles()).toBe(0);
    });
  });
});
