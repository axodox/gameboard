import { FakeGpu, FakeWebGl, recorder, stubWebGpu } from '../../../testing/effects';
import { budgets, createRenderer, haloSlots, pixelRatio, Quality, RendererKind } from './renderer';

describe('renderer', () => {
  let gpu: FakeGpu;
  let host: HTMLElement;
  let warn: ReturnType<typeof vi.spyOn>;
  /** The contexts the browser has. */
  let has: { webgl2: boolean; '2d': boolean };

  beforeEach(() => {
    gpu = new FakeGpu();
    stubWebGpu(gpu.gpu());
    has = { webgl2: true, '2d': true };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      type: string,
    ) {
      if (type === 'webgpu') return gpu.context(this);
      if (type === 'webgl2') return has.webgl2 ? new FakeWebGl().context : null;
      return has['2d'] ? recorder([], 'ctx', { canvas: this }) : null;
    } as never);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    host = document.createElement('div');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    stubWebGpu(undefined);
  });

  const lost = vi.fn();
  const make = (quality: Quality = 'high', kinds: RendererKind[] = ['webgpu', 'webgl2', '2d']) =>
    createRenderer(host, { quality, kinds, lost });
  const canvases = () => [...host.querySelectorAll('canvas')];

  it('draws coarser on low quality and on the 2D canvas', () => {
    expect(pixelRatio('webgpu', 'high', 2)).toBe(1.5);
    expect(pixelRatio('webgl2', 'high', 1.25)).toBe(1.25);
    expect(pixelRatio('2d', 'high', 2)).toBe(1);
    expect(pixelRatio('webgpu', 'low', 2)).toBe(0.6);
  });

  it('draws with WebGPU on a canvas behind the screen and one in front, which lets taps through', async () => {
    const renderer = (await make())!;
    expect(renderer.kind).toBe('webgpu');
    const [back, front] = canvases();
    expect(back.className).toBe('effects-back');
    expect(front.className).toBe('effects-front');
    expect([back.style.zIndex, front.style.zIndex]).toEqual(['0', '2']);
    expect(front.style.pointerEvents).toBe('none');
    expect(renderer.back.pool.capacity).toBe(budgets.webgpu.high[0]);
    expect(renderer.front!.pool.capacity).toBe(budgets.webgpu.high[1]);
    expect(renderer.front!.pool.reserved).toBe(haloSlots);
    renderer.resize(1000, 500.4);
    expect([front.width, front.height]).toEqual([1000, 500]);
    renderer.destroy();
    expect(canvases()).toEqual([]);
    expect(gpu.destroyed).toBe(true);
    await Promise.resolve();
    // Destroyed on purpose: not lost
    expect(lost).not.toHaveBeenCalled();
  });

  it('draws at a lower resolution and with fewer particles on low quality', async () => {
    const renderer = (await make('low'))!;
    expect(renderer.back.pool.capacity).toBe(budgets.webgpu.low[0]);
    renderer.resize(0.5, 1000);
    const [back] = canvases();
    expect([back.width, back.height]).toEqual([1, 600]);
  });

  it('says when the GPU was lost', async () => {
    await make();
    gpu.lose();
    await vi.waitFor(() => expect(lost).toHaveBeenCalledExactlyOnceWith('webgpu'));
    lost.mockClear();
  });

  it('falls back to WebGL 2 without WebGPU, without an adapter, or when a pipeline is refused', async () => {
    stubWebGpu(undefined);
    expect((await make())!.kind).toBe('webgl2');
    host = document.createElement('div');
    stubWebGpu(gpu.gpu(false));
    expect((await make())!.kind).toBe('webgl2');
    host = document.createElement('div');
    stubWebGpu(gpu.gpu());
    gpu.failPipelines = true;
    const renderer = (await make())!;
    expect(renderer.kind).toBe('webgl2');
    expect(gpu.destroyed).toBe(true);
    // The canvases of WebGPU are gone
    expect(canvases()).toHaveLength(2);
    expect(warn).toHaveBeenCalledWith('Effects: webgpu is not available.', expect.any(Error));
    // A lost WebGL context
    canvases()[1].dispatchEvent(new Event('webglcontextlost'));
    expect(lost).toHaveBeenCalledExactlyOnceWith('webgl2');
    lost.mockClear();
    renderer.destroy();
    expect(canvases()).toEqual([]);
  });

  it('falls back to the 2D canvas without a layer in front, and to nothing at all', async () => {
    has.webgl2 = false;
    const renderer = (await make('high', ['webgl2', '2d']))!;
    expect(renderer.kind).toBe('2d');
    expect(renderer.front).toBeNull();
    expect(canvases()).toHaveLength(1);
    expect(renderer.back.pool.capacity).toBe(budgets['2d'].high[0]);
    renderer.resize(100, 100);
    renderer.destroy();
    host = document.createElement('div');
    has['2d'] = false;
    expect(await make('high', ['webgl2', '2d'])).toBeNull();
    expect(canvases()).toEqual([]);
  });
});
