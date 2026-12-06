import { FrameUniforms, LayerBackend, motionTable, stride } from './particles';
import { wgslDraw, wgslUpdate } from './shaders';

/** Bytes of a particle. */
const particleBytes = stride * 4;
/**
 * The uniforms: the frame (a vec4) and the areas the tongues keep clear of (two vec4), written every frame, then the
 * motion table (a vec4 per kind).
 */
const frameFloats = 4 + 8;
const uniformBytes = frameFloats * 4 + motionTable().byteLength;
/** Particles moved by one workgroup of the update. */
const workgroup = 64;

const premultiplied: GPUBlendComponent = {
  srcFactor: 'one',
  dstFactor: 'one-minus-src-alpha',
  operation: 'add',
};

/**
 * The effects on WebGPU: the particles live in a storage buffer on the GPU, a compute pass moves them each frame,
 * and a render pass draws a quad per particle from the same buffer, blended with premultiplied alpha. The pipelines
 * are made asynchronously, so a shader the browser refuses fails `create` (and the effects fall back to WebGL 2).
 */
export class WebGpuBackend implements LayerBackend {
  private readonly frameData = new Float32Array(frameFloats);

  private constructor(
    private readonly device: GPUDevice,
    private readonly context: GPUCanvasContext,
    private readonly capacity: number,
    private readonly particles: GPUBuffer,
    private readonly uniforms: GPUBuffer,
    private readonly update: { pipeline: GPUComputePipeline; group: GPUBindGroup },
    private readonly draw: { pipeline: GPURenderPipeline; group: GPUBindGroup },
  ) {}

  /** The backend of a canvas, on `device`. */
  static async create(
    device: GPUDevice,
    canvas: HTMLCanvasElement,
    capacity: number,
  ): Promise<WebGpuBackend> {
    const context = canvas.getContext('webgpu')!;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'premultiplied' });
    const particles = device.createBuffer({
      size: capacity * particleBytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const uniforms = device.createBuffer({
      size: uniformBytes,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(uniforms, frameFloats * 4, motionTable());
    const drawModule = device.createShaderModule({ code: wgslDraw });
    const [update, draw] = await Promise.all([
      device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module: device.createShaderModule({ code: wgslUpdate }), entryPoint: 'update' },
      }),
      device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module: drawModule, entryPoint: 'vertexMain' },
        fragment: {
          module: drawModule,
          entryPoint: 'fragmentMain',
          targets: [{ format, blend: { color: premultiplied, alpha: premultiplied } }],
        },
        primitive: { topology: 'triangle-list' },
      }),
    ]);
    const group = (pipeline: GPUComputePipeline | GPURenderPipeline) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uniforms } },
          { binding: 1, resource: { buffer: particles } },
        ],
      });
    return new WebGpuBackend(
      device,
      context,
      capacity,
      particles,
      uniforms,
      { pipeline: update, group: group(update) },
      { pipeline: draw, group: group(draw) },
    );
  }

  write(slot: number, data: Float32Array<ArrayBuffer>): void {
    this.device.queue.writeBuffer(this.particles, slot * particleBytes, data);
  }

  resize(width: number, height: number): void {
    const canvas = this.context.canvas;
    canvas.width = width;
    canvas.height = height;
  }

  frame({ dt, time, width, height, clear }: FrameUniforms): void {
    const { device } = this;
    this.frameData.set([dt, time, width, height]);
    this.frameData.set(clear, 4);
    device.queue.writeBuffer(this.uniforms, 0, this.frameData);
    const encoder = device.createCommandEncoder();
    const compute = encoder.beginComputePass();
    compute.setPipeline(this.update.pipeline);
    compute.setBindGroup(0, this.update.group);
    compute.dispatchWorkgroups(Math.ceil(this.capacity / workgroup));
    compute.end();
    const render = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });
    render.setPipeline(this.draw.pipeline);
    render.setBindGroup(0, this.draw.group);
    render.draw(6, this.capacity);
    render.end();
    device.queue.submit([encoder.finish()]);
  }

  destroy(): void {
    this.context.unconfigure();
    this.particles.destroy();
    this.uniforms.destroy();
  }
}
