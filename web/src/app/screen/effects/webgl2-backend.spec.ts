import { FakeWebGl, names } from '../../../testing/effects';
import { motionTable, stride } from './particles';
import { WebGl2Backend } from './webgl2-backend';

describe('WebGl2Backend', () => {
  let gl: FakeWebGl;

  beforeEach(() => {
    gl = new FakeWebGl();
  });

  it('makes the update program with transform feedback, the draw program and two buffers', () => {
    new WebGl2Backend(gl.context, 100);
    const calls = gl.log;
    expect(calls).toContainEqual([
      'gl.transformFeedbackVaryings',
      expect.anything(),
      ['vMotion', 'vLife', 'vColor'],
      'INTERLEAVED_ATTRIBS',
    ]);
    expect(names(calls).filter((name) => name === 'gl.linkProgram')).toHaveLength(2);
    expect(calls.filter(([name]) => name === 'gl.bufferData')).toEqual([
      ['gl.bufferData', 'ARRAY_BUFFER', 100 * stride * 4, 'DYNAMIC_COPY'],
      ['gl.bufferData', 'ARRAY_BUFFER', 100 * stride * 4, 'DYNAMIC_COPY'],
    ]);
    // Per vertex for the update, per instance for the draw
    expect(
      calls.filter(([name]) => name === 'gl.vertexAttribDivisor').map(([, , divisor]) => divisor),
    ).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
    expect(calls).toContainEqual(['gl.uniform4fv', expect.anything(), motionTable()]);
    expect(calls).toContainEqual(['gl.blendFunc', 'ONE', 'ONE_MINUS_SRC_ALPHA']);
  });

  it('fails with the log of a shader which does not compile or a program which does not link', () => {
    gl.compileFails = true;
    expect(() => new WebGl2Backend(gl.context, 10)).toThrow('Effects shader: syntax error');
    gl.compileFails = false;
    gl.linkFails = true;
    expect(() => new WebGl2Backend(gl.context, 10)).toThrow('Effects program: link error');
  });

  it('writes into the buffer of the particles, moves them into the other one and draws that', () => {
    const backend = new WebGl2Backend(gl.context, 10);
    const buffers = gl.log.filter(([name]) => name === 'gl.createBuffer').length;
    expect(buffers).toBe(2);
    gl.log.length = 0;
    backend.write(3, new Float32Array(stride));
    expect(gl.log.find(([name]) => name === 'gl.bufferSubData')).toEqual([
      'gl.bufferSubData',
      'ARRAY_BUFFER',
      3 * stride * 4,
      expect.any(Float32Array),
    ]);
    const clear = new Float32Array([0, 700, 600, 1000, 1300, 700, 1900, 1000]);
    backend.frame({ dt: 0.016, time: 2, width: 1920, height: 1080, clear });
    expect(names(gl.log)).toEqual(
      expect.arrayContaining([
        'gl.beginTransformFeedback',
        'gl.drawArrays',
        'gl.endTransformFeedback',
        'gl.clear',
        'gl.drawArraysInstanced',
      ]),
    );
    expect(gl.log).toContainEqual(['gl.uniform4f', expect.anything(), 0.016, 2, 1920, 1080]);
    // The areas the flame tongues keep clear of, for the draw
    expect(gl.log).toContainEqual(['gl.uniform4fv', expect.anything(), clear]);
    expect(gl.log).toContainEqual(['gl.drawArraysInstanced', 'TRIANGLES', 0, 6, 10]);
    expect(gl.log).toContainEqual(['gl.viewport', 0, 0, 300, 150]);
    // The next frame moves them back into the first buffer
    const feedback = () =>
      gl.log
        .filter(([name, , index]) => name === 'gl.bindBufferBase' && index === 0)
        .map(([, , , buffer]) => buffer);
    backend.frame({ dt: 0.016, time: 2, width: 1920, height: 1080, clear });
    const [first, , second] = feedback();
    expect(first).not.toBe(second);
  });

  it('sizes its canvas and frees what it made', () => {
    const backend = new WebGl2Backend(gl.context, 10);
    backend.resize(640, 360);
    expect(gl.canvas).toEqual({ width: 640, height: 360 });
    backend.destroy();
    expect(names(gl.log)).toEqual(
      expect.arrayContaining([
        'gl.deleteBuffer',
        'gl.deleteVertexArray',
        'gl.deleteTransformFeedback',
        'gl.deleteProgram',
      ]),
    );
  });
});
