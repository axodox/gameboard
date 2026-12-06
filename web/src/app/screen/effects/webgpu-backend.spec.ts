import { FakeGpu, names, stubWebGpu } from '../../../testing/effects';
import { motionTable, stride } from './particles';
import { WebGpuBackend } from './webgpu-backend';

describe('WebGpuBackend', () => {
  let gpu: FakeGpu;
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    gpu = new FakeGpu();
    stubWebGpu(gpu.gpu());
    canvas = document.createElement('canvas');
    const context = gpu.context(canvas);
    canvas.getContext = (() => context) as never;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    stubWebGpu(undefined);
  });

  it('configures the canvas, the buffers and both pipelines', async () => {
    await WebGpuBackend.create(gpu.device, canvas, 100);
    const calls = gpu.log;
    expect(calls).toContainEqual([
      'context.configure',
      { device: gpu.device, format: 'bgra8unorm', alphaMode: 'premultiplied' },
    ]);
    expect(calls).toContainEqual([
      'device.createBuffer',
      { size: 100 * stride * 4, usage: 128 | 8 },
    ]);
    expect(calls).toContainEqual(['device.createBuffer', { size: 16 + 32 * 4, usage: 64 | 8 }]);
    expect(calls).toContainEqual(['queue.writeBuffer', expect.anything(), 16, motionTable()]);
    expect(names(calls)).toEqual(
      expect.arrayContaining(['device.createcomputePipeline', 'device.createrenderPipeline']),
    );
    expect(names(calls).filter((name) => name === 'device.createBindGroup')).toHaveLength(2);
  });

  it('fails when the browser refuses a pipeline', async () => {
    gpu.failPipelines = true;
    await expect(WebGpuBackend.create(gpu.device, canvas, 10)).rejects.toThrow('invalid shader');
  });

  it('writes particles, moves them in a compute pass and draws them in a render pass', async () => {
    const backend = await WebGpuBackend.create(gpu.device, canvas, 130);
    gpu.log.length = 0;
    backend.write(2, new Float32Array(stride));
    expect(gpu.log).toEqual([
      ['queue.writeBuffer', expect.anything(), 2 * stride * 4, expect.any(Float32Array)],
    ]);
    backend.frame({ dt: 0.016, time: 2, width: 1920, height: 1080 });
    const [, , , frame] = gpu.log[1];
    expect([...(frame as Float32Array)]).toEqual([0.016, 2, 1920, 1080].map(Math.fround));
    // 130 particles: three workgroups of 64
    expect(gpu.log).toContainEqual([
      'device.createCommandEncoder().beginComputePass().dispatchWorkgroups',
      3,
    ]);
    expect(gpu.log).toContainEqual([
      'device.createCommandEncoder().beginRenderPass().draw',
      6,
      130,
    ]);
    expect(names(gpu.log)).toContain('queue.submit');
  });

  it('sizes its canvas and frees what it made', async () => {
    const backend = await WebGpuBackend.create(gpu.device, canvas, 10);
    backend.resize(640, 360);
    expect([canvas.width, canvas.height]).toEqual([640, 360]);
    backend.destroy();
    expect(names(gpu.log)).toEqual(expect.arrayContaining(['context.unconfigure']));
    expect(names(gpu.log).filter((name) => name.endsWith('.destroy'))).toHaveLength(2);
  });
});
