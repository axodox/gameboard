import { Canvas2dBackend } from './canvas2d-backend';
import { LayerBackend, ParticleLayer } from './particles';
import { WebGl2Backend } from './webgl2-backend';
import { WebGpuBackend } from './webgpu-backend';

/** The ways to draw the effects, from the best. */
export type RendererKind = 'webgpu' | 'webgl2' | '2d';
export const rendererKinds: readonly RendererKind[] = ['webgpu', 'webgl2', '2d'];

/** The quality setting of the effects. */
export type Quality = 'high' | 'low';

/**
 * The particle budget of each layer (behind the screen, in front of it): the live particles are capped at it, scaled
 * to what the renderer can do. The 2D canvas has no layer in front.
 */
export const budgets: Readonly<Record<RendererKind, Record<Quality, readonly [number, number]>>> = {
  webgpu: { high: [20000, 6000], low: [5000, 1500] },
  webgl2: { high: [12000, 4000], low: [4000, 1200] },
  '2d': { high: [1500, 0], low: [700, 0] },
};

/** Slots of the layer in front kept for the halos of the avatars (more members than this get no halo). */
export const haloSlots = 64;

/** The device px per CSS px the canvases draw with: low quality and the 2D canvas draw coarser. */
export function pixelRatio(kind: RendererKind, quality: Quality, devicePixelRatio: number): number {
  if (quality === 'low') return 0.6;
  return Math.min(devicePixelRatio, kind === '2d' ? 1 : 1.5);
}

/** The canvases and layers of the effects, drawn by one kind of renderer. */
export interface EffectsRenderer {
  readonly kind: RendererKind;
  /** The layer on the canvas behind the screen. */
  readonly back: ParticleLayer;
  /** The layer on the transparent canvas in front of the screen, null for the 2D canvas. */
  readonly front: ParticleLayer | null;
  /** Sizes the canvases for a window of this size (CSS px). */
  resize(width: number, height: number): void;
  /** Removes the canvases and frees the GPU's resources. */
  destroy(): void;
}

export interface RendererOptions {
  readonly quality: Quality;
  /** The kinds to try, in order. */
  readonly kinds: readonly RendererKind[];
  /**
   * The GPU or the WebGL context of a kind was lost (a driver reset): its renderer no longer draws. It may come while
   * the renderer is still being made, and for a kind which failed and was left for the next one.
   */
  readonly lost: (kind: RendererKind) => void;
}

/** Makes the renderers of the effects (`createRenderer`); a fake one in the tests. */
export type RendererFactory = (
  host: HTMLElement,
  options: RendererOptions,
) => Promise<EffectsRenderer | null>;

/** A canvas over the whole stage: behind the screen (`back`) or in front of it, letting every tap through. */
function addCanvas(host: HTMLElement, layer: 'back' | 'front'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = `effects-${layer}`;
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    zIndex: layer === 'back' ? '0' : '2',
  });
  host.append(canvas);
  return canvas;
}

/** The backends of both layers, on canvases of the kind; throws when the browser cannot make them. */
async function backends(
  kind: RendererKind,
  back: HTMLCanvasElement,
  front: HTMLCanvasElement | null,
  [backBudget, frontBudget]: readonly [number, number],
  lost: () => void,
): Promise<{ back: LayerBackend; front: LayerBackend | null; release?: () => void }> {
  switch (kind) {
    case 'webgpu': {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw new Error('No WebGPU adapter');
      const device = await adapter.requestDevice();
      // Destroying it on purpose (the screen closes) is not a loss
      void device.lost.then((info) => info.reason !== 'destroyed' && lost());
      try {
        return {
          back: await WebGpuBackend.create(device, back, backBudget),
          front: await WebGpuBackend.create(device, front!, frontBudget),
          release: () => device.destroy(),
        };
      } catch (error) {
        device.destroy();
        throw error;
      }
    }
    case 'webgl2': {
      const context = (canvas: HTMLCanvasElement, budget: number) => {
        const gl = canvas.getContext('webgl2', {
          alpha: true,
          premultipliedAlpha: true,
          antialias: false,
          depth: false,
        });
        if (!gl) throw new Error('No WebGL 2');
        canvas.addEventListener('webglcontextlost', lost);
        return new WebGl2Backend(gl, budget);
      };
      return { back: context(back, backBudget), front: context(front!, frontBudget) };
    }
    default: {
      const context = back.getContext('2d');
      if (!context) throw new Error('No 2D canvas');
      return { back: new Canvas2dBackend(context, backBudget), front: null };
    }
  }
}

/**
 * Makes the effects' canvases in `host` with the first kind of renderer the browser supports (WebGPU, WebGL 2, then
 * the 2D canvas without the layer in front), null when none works.
 */
export const createRenderer: RendererFactory = async (host, { quality, kinds, lost }) => {
  for (const kind of kinds) {
    const back = addCanvas(host, 'back');
    const front = kind === '2d' ? null : addCanvas(host, 'front');
    try {
      const budget = budgets[kind][quality];
      const made = await backends(kind, back, front, budget, () => lost(kind));
      const layers = [made.back, made.front];
      const ratio = pixelRatio(kind, quality, window.devicePixelRatio);
      return {
        kind,
        back: new ParticleLayer(made.back, budget[0]),
        front: made.front && new ParticleLayer(made.front, budget[1], haloSlots),
        resize: (width, height) =>
          layers.forEach((layer) =>
            layer?.resize(
              Math.max(1, Math.round(width * ratio)),
              Math.max(1, Math.round(height * ratio)),
            ),
          ),
        destroy: () => {
          layers.forEach((layer) => layer?.destroy());
          made.release?.();
          back.remove();
          front?.remove();
        },
      };
    } catch (error) {
      console.warn(`Effects: ${kind} is not available.`, error);
      back.remove();
      front?.remove();
    }
  }
  return null;
};
