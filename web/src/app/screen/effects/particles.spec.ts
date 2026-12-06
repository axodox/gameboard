import { particle, RecordingBackend } from '../../../testing/effects';
import {
  Kind,
  lightRgb,
  motion,
  motionTable,
  ParticleLayer,
  ParticlePool,
  rgb,
  smoothstep,
  stride,
  writeParticle,
} from './particles';

describe('particles', () => {
  it('reads team colors and lightens them', () => {
    expect(rgb('#FF8000')).toEqual([1, 128 / 255, 0]);
    expect(lightRgb([1, 0.5, 0], 0.5)).toEqual([1, 0.75, 0.5]);
  });

  it('has a smooth step between two edges', () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
  });

  it('gives the shaders the motion of every kind as a vec4', () => {
    const table = motionTable();
    expect(table.length).toBe(Object.keys(Kind).length * 4);
    expect([...table.slice(Kind.ash * 4, Kind.ash * 4 + 4)]).toEqual(
      [...motion[Kind.ash], 0].map(Math.fround),
    );
  });

  it('writes a particle in the layout of the shaders', () => {
    const target = new Float32Array(stride * 2);
    writeParticle(target, 1, particle());
    expect([...target.slice(stride)]).toEqual([
      10,
      20,
      1,
      -2,
      0,
      2,
      4,
      Kind.ember,
      1,
      0.5,
      0.25,
      0.5,
    ]);
  });

  describe('ParticlePool', () => {
    it('gives out the slots in turn after the reserved ones, and the dead ones again', () => {
      const pool = new ParticlePool(4, 1);
      expect([pool.allocate(0, 1), pool.allocate(0, 5), pool.allocate(0, 1)]).toEqual([1, 2, 3]);
      expect(pool.live(0)).toBe(3);
      // Slot 1 died at 1, slot 2 lives until 5: the turn skips it
      expect(pool.allocate(2, 3)).toBe(1);
      expect(pool.allocate(2, 3)).toBe(3);
      expect(pool.live(2)).toBe(3);
    });

    it('spawns nothing once the budget is used up', () => {
      const pool = new ParticlePool(3, 0);
      for (let i = 0; i < 3; i++) pool.allocate(0, 10);
      expect(pool.allocate(1, 10)).toBe(-1);
      expect(pool.live(10)).toBe(0);
    });
  });

  describe('ParticleLayer', () => {
    it('sends the particles of a frame in runs of neighboring slots, then draws', () => {
      const backend = new RecordingBackend();
      const layer = new ParticleLayer(backend, 40);
      const uniforms = {
        dt: 0.016,
        time: 1,
        width: 1920,
        height: 1080,
        clear: new Float32Array(8),
      };
      // A frame without particles only draws
      layer.frame(uniforms);
      expect(backend.writes).toEqual([]);
      expect(backend.frames).toEqual([uniforms]);

      // Slots 0 to 33 are taken, then the first ones die and slots 34 to 39, 0 and 1 are next
      for (let i = 0; i < 34; i++) layer.emit(0, particle({ life: i < 2 ? 1 : 9 }));
      layer.frame(uniforms);
      backend.writes.length = 0;
      for (let i = 0; i < 8; i++) expect(layer.emit(5, particle({ x: i }))).toBe(true);
      layer.frame(uniforms);
      expect(backend.writes.map(({ slot, data }) => [slot, data.length / stride])).toEqual([
        [0, 2],
        [34, 6],
      ]);
      // The budget is used up
      expect(layer.emit(5, particle())).toBe(false);
    });

    it('writes the halos into the reserved slots every frame, the unused ones dead', () => {
      const backend = new RecordingBackend();
      const layer = new ParticleLayer(backend, 10, 2);
      layer.halos([particle({ kind: Kind.halo }), particle({ kind: Kind.halo, x: 5 }), particle()]);
      expect(backend.writes).toHaveLength(1);
      expect(backend.writes[0].slot).toBe(0);
      expect(backend.writes[0].data[stride]).toBe(5);
      layer.halos([particle({ kind: Kind.halo })]);
      // The second slot has no life
      expect(backend.writes[1].data.slice(stride)).toEqual(new Array(stride).fill(0));
      // Particles go after the halos
      layer.emit(0, particle());
      layer.frame({ dt: 0, time: 0, width: 1, height: 1, clear: new Float32Array(8) });
      expect(backend.writes[2].slot).toBe(2);
    });

    it('has no halos without reserved slots', () => {
      const backend = new RecordingBackend();
      new ParticleLayer(backend, 10).halos([particle({ kind: Kind.halo })]);
      expect(backend.writes).toEqual([]);
    });
  });
});
