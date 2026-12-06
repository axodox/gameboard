import {
  FrameUniforms,
  Kind,
  LayerBackend,
  ParticleLayer,
  Spawn,
} from '../app/screen/effects/particles';
import { EffectsRenderer, RendererKind } from '../app/screen/effects/renderer';
import { AnimationFrames } from '../app/screen/effects/screen-effects';

/** A call recorded by a `recorder`: what was called (`gl.drawArrays`) and its arguments. */
export type Call = [string, ...unknown[]];

/**
 * A stand-in for a browser API object (a WebGL context, a GPU device, a 2D context): every method records its call
 * in `log` and answers another recorder, so chained calls work (`encoder.beginRenderPass().setPipeline(…)`).
 * `members` replaces methods and properties; other properties set on it are kept.
 */
export function recorder<T>(log: Call[], path: string, members: object = {}): T {
  return new Proxy(members as Record<string | symbol, unknown>, {
    get(target, name) {
      // Not a promise (an `await` asks)
      if (name === 'then') return undefined;
      if (name in target) return target[name];
      return (...args: unknown[]) => {
        log.push([`${path}.${String(name)}`, ...args]);
        return recorder(log, `${path}.${String(name)}()`);
      };
    },
  }) as T;
}

/** The names of the recorded calls. */
export function names(log: Call[]): string[] {
  return log.map(([name]) => name);
}

/**
 * A WebGL 2 context of the tests: its constants are their names (`gl.FLOAT` is `'FLOAT'`), so the calls read well,
 * and shaders compile and programs link unless told to fail.
 */
export class FakeWebGl {
  readonly log: Call[] = [];
  readonly canvas = { width: 0, height: 0 };
  compileFails = false;
  linkFails = false;

  get context(): WebGL2RenderingContext {
    const members = {
      canvas: this.canvas,
      drawingBufferWidth: 300,
      drawingBufferHeight: 150,
      getShaderParameter: () => !this.compileFails,
      getProgramParameter: () => !this.linkFails,
      getShaderInfoLog: () => 'syntax error',
      getProgramInfoLog: () => 'link error',
    };
    const calls = recorder<Record<string, unknown>>(this.log, 'gl', members);
    return new Proxy(calls, {
      get: (target, name) =>
        typeof name === 'string' && /^[A-Z][A-Z0-9_]*$/.test(name) ? name : target[name as string],
    }) as unknown as WebGL2RenderingContext;
  }
}

/** A GPU device of the tests, with its adapter and `navigator.gpu`. */
export class FakeGpu {
  readonly log: Call[] = [];
  /** The pipelines are refused (a shader the browser does not take). */
  failPipelines = false;
  destroyed = false;
  private loseDevice!: (info: GPUDeviceLostInfo) => void;

  readonly device = recorder<GPUDevice>(this.log, 'device', {
    queue: recorder(this.log, 'queue'),
    lost: new Promise<GPUDeviceLostInfo>((resolve) => (this.loseDevice = resolve)),
    createComputePipelineAsync: (descriptor: unknown) => this.pipeline('compute', descriptor),
    createRenderPipelineAsync: (descriptor: unknown) => this.pipeline('render', descriptor),
    destroy: () => {
      this.destroyed = true;
      this.loseDevice({ reason: 'destroyed', message: '' } as GPUDeviceLostInfo);
    },
  });

  /** `navigator.gpu`, with an adapter unless `adapter` is false. */
  gpu(adapter = true): GPU {
    return {
      requestAdapter: async () =>
        adapter ? ({ requestDevice: async () => this.device } as unknown as GPUAdapter) : null,
      getPreferredCanvasFormat: () => 'bgra8unorm',
    } as unknown as GPU;
  }

  /** The WebGPU context of a canvas. */
  context(canvas: HTMLCanvasElement): GPUCanvasContext {
    return recorder(this.log, 'context', { canvas });
  }

  /** The browser loses the device (a driver reset). */
  lose(): void {
    this.loseDevice({ reason: 'unknown', message: 'reset' } as GPUDeviceLostInfo);
  }

  private async pipeline(kind: string, descriptor: unknown) {
    this.log.push([`device.create${kind}Pipeline`, descriptor]);
    if (this.failPipelines) throw new Error('invalid shader');
    return recorder(this.log, `${kind}Pipeline`);
  }
}

/** Makes `navigator.gpu` and the WebGPU globals what a test needs (undefined: a browser without WebGPU). */
export function stubWebGpu(gpu: GPU | undefined): void {
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: gpu });
  vi.stubGlobal('GPUBufferUsage', { STORAGE: 128, COPY_DST: 8, UNIFORM: 64 });
}

/** A backend which keeps what it is given. */
export class RecordingBackend implements LayerBackend {
  readonly writes: { slot: number; data: number[] }[] = [];
  readonly frames: FrameUniforms[] = [];
  readonly sizes: [number, number][] = [];
  destroyed = false;

  write(slot: number, data: Float32Array): void {
    this.writes.push({ slot, data: [...data] });
  }

  frame(uniforms: FrameUniforms): void {
    this.frames.push(uniforms);
  }

  resize(width: number, height: number): void {
    this.sizes.push([width, height]);
  }

  destroy(): void {
    this.destroyed = true;
  }
}

/** A renderer of the tests: layers on recording backends (none in front for the 2D canvas). */
export class FakeRenderer implements EffectsRenderer {
  readonly backBackend = new RecordingBackend();
  readonly frontBackend = new RecordingBackend();
  readonly back: ParticleLayer;
  readonly front: ParticleLayer | null;
  readonly sizes: [number, number][] = [];
  destroyed = false;

  constructor(
    readonly kind: RendererKind = 'webgpu',
    capacity = 2000,
  ) {
    this.back = new ParticleLayer(this.backBackend, capacity);
    this.front = kind === '2d' ? null : new ParticleLayer(this.frontBackend, capacity, 8);
  }

  resize(width: number, height: number): void {
    this.sizes.push([width, height]);
  }

  destroy(): void {
    this.destroyed = true;
  }
}

/** Animation frames run by the test. */
export class ManualFrames implements AnimationFrames {
  private next = 1;
  readonly pending = new Map<number, FrameRequestCallback>();

  request(callback: FrameRequestCallback): number {
    this.pending.set(this.next, callback);
    return this.next++;
  }

  cancel(handle: number): void {
    this.pending.delete(handle);
  }

  /** Runs the frames asked for, at `timestamp` (ms). */
  run(timestamp: number): void {
    const callbacks = [...this.pending.values()];
    this.pending.clear();
    callbacks.forEach((callback) => callback(timestamp));
  }
}

/** A particle of the tests. */
export function particle(overrides: Partial<Spawn> = {}): Spawn {
  return {
    kind: Kind.ember,
    x: 10,
    y: 20,
    vx: 1,
    vy: -2,
    life: 2,
    size: 4,
    color: [1, 0.5, 0.25],
    seed: 0.5,
    ...overrides,
  };
}
