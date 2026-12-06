import { FrameUniforms, Kind, LayerBackend, lightRgb, Rgb, smoothstep, stride } from './particles';
import { simulate } from './simulate';

/** How a particle fades in and out over its life (`t` from 0 to 1), as in the shaders. */
function fade(t: number, fadeIn: number, fadeOut: number): number {
  return smoothstep(0, fadeIn, t) * (1 - smoothstep(fadeOut, 1, t));
}

const css = ([r, g, b]: Rgb, alpha = 1) =>
  `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;

/** The size of the glow sprites, in px. */
const spriteSize = 64;

/**
 * The effects on a 2D canvas, when the browser has neither WebGPU nor WebGL 2: the particles move on the CPU
 * (`simulate`), flames and embers are drawn as glowing sprites (made once per color) added onto the canvas, ash as
 * small grey flakes. Only the layer behind the screen uses it, with a small budget.
 */
export class Canvas2dBackend implements LayerBackend {
  private readonly state: Float32Array;
  private readonly sprites = new Map<string, HTMLCanvasElement>();

  constructor(
    private readonly context: CanvasRenderingContext2D,
    capacity: number,
  ) {
    this.state = new Float32Array(capacity * stride);
  }

  write(slot: number, data: Float32Array<ArrayBuffer>): void {
    this.state.set(data, slot * stride);
  }

  resize(width: number, height: number): void {
    this.context.canvas.width = width;
    this.context.canvas.height = height;
  }

  frame(uniforms: FrameUniforms): void {
    simulate(this.state, uniforms);
    const { context: ctx, state } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(
      ctx.canvas.width / uniforms.width,
      0,
      0,
      ctx.canvas.height / uniforms.height,
      0,
      0,
    );
    for (let at = 0; at < state.length; at += stride) {
      const age = state[at + 4];
      const life = state[at + 5];
      if (age >= life) continue;
      const t = age / life;
      const [x, y, size, kind] = [state[at], state[at + 1], state[at + 6], state[at + 7]];
      const color: Rgb = [state[at + 8], state[at + 9], state[at + 10]];
      if (kind === Kind.ash) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.55 * fade(t, 0.15, 0.75);
        ctx.fillStyle = css(color);
        const tumble = 0.25 + 0.75 * Math.abs(Math.cos(age * 2));
        ctx.fillRect(x - size * tumble, y - size * 0.6, size * tumble * 2, size * 1.2);
      } else if (kind === Kind.ember || kind === Kind.spark) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = fade(t, 0.05, 0.7);
        const r = size * (1 - 0.65 * t) * 2.5;
        ctx.drawImage(this.sprite('ember', color), x - r, y - r, r * 2, r * 2);
      } else {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = fade(t, 0.1, 0.55) * 0.8;
        const s = size * (0.55 + 0.45 * smoothstep(0, 0.15, t)) * (1 - 0.75 * t);
        ctx.drawImage(this.sprite('flame', color), x - s * 0.6, y - s * 1.3, s * 1.2, s * 2);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  destroy(): void {
    this.sprites.clear();
  }

  /** A glow of the color: a flame (white core, team colored edge) or an ember (light core, team colored glow). */
  private sprite(shape: 'flame' | 'ember', color: Rgb): HTMLCanvasElement {
    const key = `${shape} ${color.join()}`;
    let sprite = this.sprites.get(key);
    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = spriteSize;
      const ctx = sprite.getContext('2d')!;
      const half = spriteSize / 2;
      const gradient = ctx.createRadialGradient(half, half * 1.25, 0, half, half, half);
      const stops: [number, string][] =
        shape === 'flame'
          ? [
              [0, 'rgba(255, 244, 204, 0.9)'],
              [0.3, css(lightRgb(color, 0.45), 0.8)],
              [0.55, css(color, 0.5)],
              [1, css(color, 0)],
            ]
          : [
              [0, css(lightRgb(color, 0.6))],
              [0.3, css(color, 0.6)],
              [1, css(color, 0)],
            ];
      for (const [offset, stop] of stops) gradient.addColorStop(offset, stop);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, spriteSize, spriteSize);
      this.sprites.set(key, sprite);
    }
    return sprite;
  }
}
