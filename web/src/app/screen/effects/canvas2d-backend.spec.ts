import { Call, names, particle, recorder } from '../../../testing/effects';
import { Canvas2dBackend } from './canvas2d-backend';
import { Kind, stride, writeParticle } from './particles';

describe('Canvas2dBackend', () => {
  let log: Call[];
  let context: CanvasRenderingContext2D;
  let sprites: Call[];

  beforeEach(() => {
    log = [];
    sprites = [];
    context = recorder(log, 'ctx', { canvas: { width: 0, height: 0 } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() =>
      recorder(sprites, 'sprite', {}),
    );
  });

  const uniforms = { dt: 0.02, time: 1, width: 1920, height: 1080, clear: new Float32Array(8) };

  it('sizes its canvas and draws it at the scale of the reference screen', () => {
    const backend = new Canvas2dBackend(context, 4);
    backend.resize(960, 540);
    expect(context.canvas).toEqual({ width: 960, height: 540 });
    backend.frame(uniforms);
    expect(log).toContainEqual(['ctx.clearRect', 0, 0, 960, 540]);
    expect(log).toContainEqual(['ctx.setTransform', 0.5, 0, 0, 0.5, 0, 0]);
    // Nothing alive: nothing drawn
    expect(names(log)).not.toContain('ctx.drawImage');
  });

  it('moves the particles and draws flames and embers as glowing sprites, ash as flakes', () => {
    const backend = new Canvas2dBackend(context, 5);
    const data = new Float32Array(stride * 5);
    writeParticle(data, 0, particle({ kind: Kind.flame }));
    writeParticle(data, 1, particle({ kind: Kind.ember }));
    writeParticle(data, 2, particle({ kind: Kind.spark }));
    writeParticle(data, 3, particle({ kind: Kind.ash, color: [0.5, 0.5, 0.5] }));
    writeParticle(data, 4, particle({ kind: Kind.flame, life: 0 }));
    backend.write(0, data);
    backend.frame(uniforms);
    expect(names(log).filter((name) => name === 'ctx.drawImage')).toHaveLength(3);
    expect(log).toContainEqual([
      'ctx.fillRect',
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    ]);
    expect((context as unknown as { fillStyle: string }).fillStyle).toBe('rgba(128, 128, 128, 1)');
    expect(context.globalAlpha).toBe(1);
    expect(context.globalCompositeOperation).toBe('source-over');
    // A sprite per shape and color, made once: ember and spark share one
    const made = () =>
      names(sprites).filter((name) => name === 'sprite.createRadialGradient').length;
    expect(made()).toBe(2);
    backend.frame(uniforms);
    expect(made()).toBe(2);
    backend.destroy();
    backend.frame(uniforms);
    expect(made()).toBe(4);
  });
});
