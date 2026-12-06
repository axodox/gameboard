import { FrameUniforms, LayerBackend, motionTable, stride } from './particles';
import { glslFragment, glslNothing, glslUpdate, glslVertex } from './shaders';

/** Bytes of a particle. */
const particleBytes = stride * 4;

/** Compiles and links a program; throws with the driver's log when that fails. */
function program(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  varyings: string[] = [],
): WebGLProgram {
  const result = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`Effects shader: ${gl.getShaderInfoLog(shader)}`);
    }
    gl.attachShader(result, shader);
    // Marked for deletion: it goes with the program
    gl.deleteShader(shader);
  }
  if (varyings.length) gl.transformFeedbackVaryings(result, varyings, gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(result);
  if (!gl.getProgramParameter(result, gl.LINK_STATUS)) {
    throw new Error(`Effects program: ${gl.getProgramInfoLog(result)}`);
  }
  return result;
}

/**
 * The effects on WebGL 2: the particles live in two buffers on the GPU. Each frame the update program moves them
 * from one buffer into the other with transform feedback (ping-pong), then the draw program reads the new buffer as
 * instance attributes and draws a quad per particle, blended with premultiplied alpha.
 */
export class WebGl2Backend implements LayerBackend {
  private readonly buffers: WebGLBuffer[];
  private readonly updateProgram: WebGLProgram;
  private readonly drawProgram: WebGLProgram;
  /** Per buffer: the vertex arrays which read it for the update and for the draw. */
  private readonly updateInputs: WebGLVertexArrayObject[];
  private readonly drawInputs: WebGLVertexArrayObject[];
  private readonly feedback: WebGLTransformFeedback;
  private readonly updateFrame: WebGLUniformLocation | null;
  private readonly drawFrame: WebGLUniformLocation | null;
  private readonly drawClear: WebGLUniformLocation | null;
  /** The buffer which holds the particles. */
  private current = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly capacity: number,
  ) {
    this.updateProgram = program(gl, glslUpdate, glslNothing, ['vMotion', 'vLife', 'vColor']);
    this.drawProgram = program(gl, glslVertex, glslFragment);
    this.buffers = [0, 1].map(() => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, capacity * particleBytes, gl.DYNAMIC_COPY);
      return buffer;
    });
    this.updateInputs = this.buffers.map((buffer) => this.vertexArray(buffer, 0));
    this.drawInputs = this.buffers.map((buffer) => this.vertexArray(buffer, 1));
    // A buffer may not be bound elsewhere while transform feedback writes it
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.feedback = gl.createTransformFeedback();
    this.updateFrame = gl.getUniformLocation(this.updateProgram, 'uFrame');
    this.drawFrame = gl.getUniformLocation(this.drawProgram, 'uFrame');
    this.drawClear = gl.getUniformLocation(this.drawProgram, 'uClear');
    gl.useProgram(this.updateProgram);
    gl.uniform4fv(gl.getUniformLocation(this.updateProgram, 'uKinds'), motionTable());
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  write(slot: number, data: Float32Array<ArrayBuffer>): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[this.current]);
    gl.bufferSubData(gl.ARRAY_BUFFER, slot * particleBytes, data);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  resize(width: number, height: number): void {
    const canvas = this.gl.canvas;
    canvas.width = width;
    canvas.height = height;
  }

  frame({ dt, time, width, height, clear }: FrameUniforms): void {
    const { gl } = this;
    const next = 1 - this.current;
    gl.useProgram(this.updateProgram);
    gl.uniform4f(this.updateFrame, dt, time, width, height);
    gl.bindVertexArray(this.updateInputs[this.current]);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.buffers[next]);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, this.capacity);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    this.current = next;

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.drawProgram);
    gl.uniform4f(this.drawFrame, dt, time, width, height);
    gl.uniform4fv(this.drawClear, clear);
    gl.bindVertexArray(this.drawInputs[this.current]);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.capacity);
    gl.bindVertexArray(null);
  }

  destroy(): void {
    const { gl } = this;
    this.buffers.forEach((buffer) => gl.deleteBuffer(buffer));
    [...this.updateInputs, ...this.drawInputs].forEach((array) => gl.deleteVertexArray(array));
    gl.deleteTransformFeedback(this.feedback);
    gl.deleteProgram(this.updateProgram);
    gl.deleteProgram(this.drawProgram);
  }

  /** A vertex array reading the particles of `buffer`: per vertex for the update, per instance for the draw. */
  private vertexArray(buffer: WebGLBuffer, divisor: number): WebGLVertexArrayObject {
    const { gl } = this;
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let location = 0; location < 3; location++) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 4, gl.FLOAT, false, particleBytes, location * 16);
      gl.vertexAttribDivisor(location, divisor);
    }
    gl.bindVertexArray(null);
    return array;
  }
}
