import { Kind } from './particles';

/*
 * The shaders of the effects, in GLSL ES 3.0 (WebGL 2) and WGSL (WebGPU). Both do the same, with the particle layout
 * of `particles.ts` (three vec4: position and velocity; age, life, size and kind; color and seed) and the uniforms
 * of a frame (dt, time, width, height; the two areas the flame tongues keep clear of, see `clearAreas`) followed by the
 * motion table (a vec4 per kind):
 *
 * - The update moves each live particle: it rises, slows down with its drag and takes the speed of the wind, a slowly
 *   changing curl noise field blowing diagonally upwards towards the center of the screen, where the two teams'
 *   particles meet and swirl. `simulate.ts` is the same on the CPU, for the 2D fallback.
 * - The draw makes a quad per particle (six vertices, no vertex buffer): flames are noise animated teardrops in a
 *   white, yellow and team colored ramp, embers and sparks glowing capsules stretched along their velocity (a short
 *   motion trail), ash tumbling grey flakes, fog soft noisy puffs, halos a pulsing glow outside an avatar's ring
 *   (not at its bottom, where the score pill is). Fire is drawn additively (alpha 0 in premultiplied blending), ash
 *   and fog are blended over.
 */

/** The kinds as constants of the shaders (`FLAME`, `EMBER`, …, see `Kind`). */
const kindConstants = (type: string, suffix: string) =>
  Object.entries(Kind)
    .map(([name, value]) => `const ${type}${name.toUpperCase()} = ${value}${suffix};`)
    .join(' ');
const glslKinds = kindConstants('int ', '');
const wgslKinds = kindConstants('', 'u');

const glslNoise = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec2 curl(vec2 p) {
  float dx = noise(p + vec2(0.1, 0.0)) - noise(p - vec2(0.1, 0.0));
  float dy = noise(p + vec2(0.0, 0.1)) - noise(p - vec2(0.0, 0.1));
  return vec2(dy, -dx) / 0.2;
}
vec2 wind(vec2 pos, float time, vec2 view) {
  float toward = clamp((view.x * 0.5 - pos.x) / (view.x * 0.5), -1.0, 1.0);
  float swirl = 50.0 + 70.0 * (1.0 - abs(toward));
  return vec2(toward * 90.0, -55.0) + curl(pos / 260.0 + vec2(time * 0.07, -time * 0.05)) * swirl;
}`;

/** WebGL 2: moves the particles with transform feedback (from one buffer into the other). */
export const glslUpdate = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aMotion;
layout(location = 1) in vec4 aLife;
layout(location = 2) in vec4 aColor;
uniform vec4 uFrame;
uniform vec4 uKinds[8];
out vec4 vMotion;
out vec4 vLife;
out vec4 vColor;
${glslNoise}
void main() {
  vec2 pos = aMotion.xy;
  vec2 vel = aMotion.zw;
  float dt = uFrame.x;
  if (aLife.x < aLife.y) {
    vec4 k = uKinds[int(aLife.w + 0.5)];
    vec2 accel = vec2(0.0, -k.x) - vel * k.y + (wind(pos, uFrame.y, uFrame.zw) - vel) * k.z;
    vel += accel * dt;
    pos += vel * dt;
  }
  vMotion = vec4(pos, vel);
  vLife = vec4(aLife.x + dt, aLife.yzw);
  vColor = aColor;
}`;

/** WebGL 2: the update draws nothing (the rasterizer is off), but a program needs a fragment shader. */
export const glslNothing = `#version 300 es
precision mediump float;
out vec4 outColor;
void main() { outColor = vec4(0.0); }`;

export const glslVertex = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aMotion;
layout(location = 1) in vec4 aLife;
layout(location = 2) in vec4 aColor;
uniform vec4 uFrame;
out vec2 vQuad;
out vec2 vPos;
flat out vec2 vExtent;
flat out vec3 vColor;
flat out float vT;
flat out int vKind;
flat out float vSeed;
${glslKinds}
const vec2 corners[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0),
                                vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0));
void main() {
  vec2 corner = corners[gl_VertexID % 6];
  float age = aLife.x;
  float life = aLife.y;
  float size = aLife.z;
  int kind = int(aLife.w + 0.5);
  float t = clamp(age / max(life, 0.001), 0.0, 1.0);
  vec2 center = aMotion.xy;
  vec2 vel = aMotion.zw;
  vec2 axisX = vec2(1.0, 0.0);
  vec2 axisY = vec2(0.0, 1.0);
  vec2 extent = vec2(size);
  if (kind == FLAME || kind == TONGUE) {
    float s = size * (0.55 + 0.45 * smoothstep(0.0, 0.15, t)) * (1.0 - 0.75 * t);
    extent = vec2(s * (kind == TONGUE ? 0.45 : 0.6), s);
    center.y -= s * 0.3;
  } else if (kind == LICK) {
    extent = vec2(size * 0.5 * mix(0.55, 0.25, t), size * 0.85 * mix(0.5, 1.2, t));
    center.y -= extent.y * 0.8;
  } else if (kind == EMBER || kind == SPARK) {
    float speed = length(vel);
    vec2 dir = speed > 1.0 ? vel / speed : vec2(0.0, -1.0);
    float r = size * mix(1.0, 0.35, t);
    float trail = speed * 0.06;
    axisY = dir;
    axisX = vec2(-dir.y, dir.x);
    extent = vec2(r, r + trail * 0.5);
    center -= dir * trail * 0.5;
  } else if (kind == ASH) {
    float angle = aColor.a * 6.283 + age * (1.2 + aColor.a * 2.0);
    float tumble = 0.25 + 0.75 * abs(cos(age * (1.5 + aColor.a * 2.5)));
    axisX = vec2(cos(angle), sin(angle));
    axisY = vec2(-axisX.y, axisX.x);
    extent = vec2(size * tumble, size * 0.6);
  } else if (kind == FOG) {
    extent = vec2(size * (0.9 + 0.25 * t));
  }
  vec2 quad = corner * extent;
  vec2 p = center + axisX * quad.x + axisY * quad.y;
  bool dead = age >= life;
  gl_Position = dead ? vec4(0.0, 0.0, 2.0, 1.0) : vec4(p.x / uFrame.z * 2.0 - 1.0, 1.0 - p.y / uFrame.w * 2.0, 0.0, 1.0);
  vQuad = quad;
  vPos = p;
  vExtent = extent;
  vColor = aColor.rgb;
  vT = t;
  vKind = kind;
  vSeed = aColor.a;
}`;

export const glslFragment = `#version 300 es
precision highp float;
in vec2 vQuad;
in vec2 vPos;
flat in vec2 vExtent;
flat in vec3 vColor;
flat in float vT;
flat in int vKind;
flat in float vSeed;
uniform vec4 uFrame;
uniform vec4 uClear[2];
out vec4 outColor;
${glslKinds}
${glslNoise}
// 1 inside the areas the tongues keep clear of (the members), fading to 0 within 40 px around them
float clearing(vec2 p) {
  float inside = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 d = max(uClear[i].xy - p, p - uClear[i].zw);
    inside = max(inside, 1.0 - smoothstep(0.0, 40.0, max(d.x, d.y)));
  }
  return inside;
}
float fade(float t, float fadeIn, float fadeOut) {
  return smoothstep(0.0, fadeIn, t) * (1.0 - smoothstep(fadeOut, 1.0, t));
}
vec3 fireRamp(float h, vec3 team) {
  vec3 c = mix(team * 0.5, team, smoothstep(0.0, 0.45, h));
  c = mix(c, mix(team, vec3(1.0), 0.4), smoothstep(0.45, 0.8, h));
  return mix(c, vec3(1.0, 0.96, 0.8), smoothstep(0.8, 1.0, h));
}
void main() {
  vec2 uv = vec2(vQuad.x, -vQuad.y) / vExtent;
  float time = uFrame.y;
  if (vKind == FLAME || vKind == LICK || vKind == TONGUE) {
    float width = mix(1.0, 0.35, clamp((uv.y + 1.0) * 0.5, 0.0, 1.0));
    float n = noise(vec2(uv.x * 2.5 + vSeed * 17.0, uv.y * 2.0 - time * 3.5 + vSeed * 31.0));
    float d = length(vec2(uv.x / width, uv.y * 0.9 + 0.1)) + (n - 0.5) * 0.55;
    // Faded out towards the edges of the quad, so the noise never shows its straight sides
    vec2 edges = 1.0 - smoothstep(0.75, 1.0, abs(uv));
    float body = clamp(1.0 - d, 0.0, 1.0) * edges.x * edges.y;
    float gain = vKind == LICK ? 0.9 : vKind == TONGUE ? 0.45 : 0.7;
    vec3 c = fireRamp(body * (1.0 - 0.55 * vT), vColor) * pow(body, 1.3) * fade(vT, 0.1, 0.55) * gain;
    if (vKind == TONGUE) c *= 1.0 - 0.85 * clearing(vPos);
    outColor = vec4(c, 0.0);
  } else if (vKind == EMBER || vKind == SPARK) {
    float seg = max(vExtent.y - vExtent.x, 0.0);
    float y = -vQuad.y;
    float d = length(vec2(vQuad.x, y - clamp(y, -seg, seg))) / vExtent.x;
    float along = seg > 0.0 ? (y + seg) / (2.0 * seg) : 1.0;
    float bright = exp(-d * d * 4.0) * mix(0.15, 1.0, along) * fade(vT, 0.05, 0.7);
    vec3 hot = vKind == SPARK ? vec3(1.0, 0.85, 0.63) : mix(vColor, vec3(1.0), 0.6);
    outColor = vec4(mix(vColor, hot, exp(-d * d * 12.0)) * bright * 1.4, 0.0);
  } else if (vKind == ASH) {
    float edge = max(abs(uv.x), abs(uv.y));
    float a = (1.0 - smoothstep(0.55, 1.0, edge)) * 0.55 * fade(vT, 0.15, 0.75);
    outColor = vec4(vColor * a, a);
  } else if (vKind == FOG) {
    float n = noise(uv * 1.7 + vec2(vSeed * 9.0, time * 0.25));
    float d = length(uv) + (n - 0.5) * 0.5;
    float a = (1.0 - smoothstep(0.2, 1.0, d)) * 0.22 * fade(vT, 0.3, 0.6);
    outColor = vec4(vColor * a, a);
  } else {
    float r = length(uv);
    float ring = 1.0 / 1.75;
    float pulse = 0.82 + 0.18 * sin(time * (3.0 + vSeed * 2.0) + vSeed * 40.0);
    float glow = r < ring * 0.96 ? 0.0 : exp(-max(r - ring, 0.0) / (1.0 - ring) * 3.5) * (1.0 - smoothstep(0.9, 1.0, r));
    // Not at the bottom of the ring, where the member's score pill overlaps it (0.63 radii below its center, in a quad
    // of 1.75 radii): the pill stays dark and readable
    glow *= smoothstep(-0.36, -0.12, uv.y);
    outColor = vec4(vColor * glow * pulse, 0.0);
  }
}`;

const wgslNoise = `
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x),
             mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn curl(p: vec2f) -> vec2f {
  let dx = noise(p + vec2f(0.1, 0.0)) - noise(p - vec2f(0.1, 0.0));
  let dy = noise(p + vec2f(0.0, 0.1)) - noise(p - vec2f(0.0, 0.1));
  return vec2f(dy, -dx) / 0.2;
}
fn wind(pos: vec2f, time: f32, view: vec2f) -> vec2f {
  let toward = clamp((view.x * 0.5 - pos.x) / (view.x * 0.5), -1.0, 1.0);
  let swirl = 50.0 + 70.0 * (1.0 - abs(toward));
  return vec2f(toward * 90.0, -55.0) + curl(pos / 260.0 + vec2f(time * 0.07, -time * 0.05)) * swirl;
}`;

const wgslTypes = `
struct Particle { motion: vec4f, life: vec4f, color: vec4f };
struct Frame { frame: vec4f, clear: array<vec4f, 2>, kinds: array<vec4f, 8> };
${wgslKinds}`;

/** WebGPU: moves the particles in a compute pass. */
export const wgslUpdate = `${wgslTypes}
@group(0) @binding(0) var<uniform> u: Frame;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
${wgslNoise}
@compute @workgroup_size(64)
fn update(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&particles)) { return; }
  var p = particles[i];
  let dt = u.frame.x;
  if (p.life.x < p.life.y) {
    let k = u.kinds[u32(p.life.w + 0.5)];
    var vel = p.motion.zw;
    var pos = p.motion.xy;
    let accel = vec2f(0.0, -k.x) - vel * k.y + (wind(pos, u.frame.y, u.frame.zw) - vel) * k.z;
    vel += accel * dt;
    pos += vel * dt;
    p.motion = vec4f(pos, vel);
  }
  p.life.x += dt;
  particles[i] = p;
}`;

/** WebGPU: draws a quad per particle, reading the particles from the storage buffer. */
export const wgslDraw = `${wgslTypes}
@group(0) @binding(0) var<uniform> u: Frame;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
${wgslNoise}
struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) quad: vec2f,
  @location(1) @interpolate(flat) extent: vec2f,
  @location(2) @interpolate(flat) color: vec3f,
  @location(3) @interpolate(flat) t: f32,
  @location(4) @interpolate(flat) kind: u32,
  @location(5) @interpolate(flat) seed: f32,
  @location(6) pos: vec2f,
};
fn fade(t: f32, fadeIn: f32, fadeOut: f32) -> f32 {
  return smoothstep(0.0, fadeIn, t) * (1.0 - smoothstep(fadeOut, 1.0, t));
}
// 1 inside the areas the tongues keep clear of (the members), fading to 0 within 40 px around them
fn clearing(p: vec2f) -> f32 {
  var inside = 0.0;
  for (var i = 0; i < 2; i++) {
    let d = max(u.clear[i].xy - p, p - u.clear[i].zw);
    inside = max(inside, 1.0 - smoothstep(0.0, 40.0, max(d.x, d.y)));
  }
  return inside;
}
fn fireRamp(h: f32, team: vec3f) -> vec3f {
  var c = mix(team * 0.5, team, smoothstep(0.0, 0.45, h));
  c = mix(c, mix(team, vec3f(1.0), 0.4), smoothstep(0.45, 0.8, h));
  return mix(c, vec3f(1.0, 0.96, 0.8), smoothstep(0.8, 1.0, h));
}
@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Varyings {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
                                vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let p = particles[instance];
  let corner = corners[vertex];
  let age = p.life.x;
  let life = p.life.y;
  let size = p.life.z;
  let kind = u32(p.life.w + 0.5);
  let t = clamp(age / max(life, 0.001), 0.0, 1.0);
  var center = p.motion.xy;
  let vel = p.motion.zw;
  var axisX = vec2f(1.0, 0.0);
  var axisY = vec2f(0.0, 1.0);
  var extent = vec2f(size);
  if (kind == FLAME || kind == TONGUE) {
    let s = size * (0.55 + 0.45 * smoothstep(0.0, 0.15, t)) * (1.0 - 0.75 * t);
    extent = vec2f(s * select(0.6, 0.45, kind == TONGUE), s);
    center.y -= s * 0.3;
  } else if (kind == LICK) {
    extent = vec2f(size * 0.5 * mix(0.55, 0.25, t), size * 0.85 * mix(0.5, 1.2, t));
    center.y -= extent.y * 0.8;
  } else if (kind == EMBER || kind == SPARK) {
    let speed = length(vel);
    let dir = select(vec2f(0.0, -1.0), vel / max(speed, 0.001), speed > 1.0);
    let r = size * mix(1.0, 0.35, t);
    let trail = speed * 0.06;
    axisY = dir;
    axisX = vec2f(-dir.y, dir.x);
    extent = vec2f(r, r + trail * 0.5);
    center -= dir * trail * 0.5;
  } else if (kind == ASH) {
    let angle = p.color.a * 6.283 + age * (1.2 + p.color.a * 2.0);
    let tumble = 0.25 + 0.75 * abs(cos(age * (1.5 + p.color.a * 2.5)));
    axisX = vec2f(cos(angle), sin(angle));
    axisY = vec2f(-axisX.y, axisX.x);
    extent = vec2f(size * tumble, size * 0.6);
  } else if (kind == FOG) {
    extent = vec2f(size * (0.9 + 0.25 * t));
  }
  let quad = corner * extent;
  let at = center + axisX * quad.x + axisY * quad.y;
  var result: Varyings;
  result.position = select(
    vec4f(at.x / u.frame.z * 2.0 - 1.0, 1.0 - at.y / u.frame.w * 2.0, 0.0, 1.0),
    vec4f(0.0, 0.0, 2.0, 1.0),
    age >= life);
  result.quad = quad;
  result.extent = extent;
  result.color = p.color.rgb;
  result.t = t;
  result.kind = kind;
  result.seed = p.color.a;
  result.pos = at;
  return result;
}
@fragment
fn fragmentMain(v: Varyings) -> @location(0) vec4f {
  let uv = vec2f(v.quad.x, -v.quad.y) / v.extent;
  let time = u.frame.y;
  if (v.kind == FLAME || v.kind == LICK || v.kind == TONGUE) {
    let width = mix(1.0, 0.35, clamp((uv.y + 1.0) * 0.5, 0.0, 1.0));
    let n = noise(vec2f(uv.x * 2.5 + v.seed * 17.0, uv.y * 2.0 - time * 3.5 + v.seed * 31.0));
    let d = length(vec2f(uv.x / width, uv.y * 0.9 + 0.1)) + (n - 0.5) * 0.55;
    let edges = 1.0 - smoothstep(vec2f(0.75), vec2f(1.0), abs(uv));
    let body = clamp(1.0 - d, 0.0, 1.0) * edges.x * edges.y;
    let gain = select(select(0.7, 0.45, v.kind == TONGUE), 0.9, v.kind == LICK);
    let c = fireRamp(body * (1.0 - 0.55 * v.t), v.color) * pow(body, 1.3) * fade(v.t, 0.1, 0.55) * gain;
    return vec4f(c * select(1.0, 1.0 - 0.85 * clearing(v.pos), v.kind == TONGUE), 0.0);
  }
  if (v.kind == EMBER || v.kind == SPARK) {
    let seg = max(v.extent.y - v.extent.x, 0.0);
    let y = -v.quad.y;
    let d = length(vec2f(v.quad.x, y - clamp(y, -seg, seg))) / v.extent.x;
    let along = select(1.0, (y + seg) / (2.0 * seg), seg > 0.0);
    let bright = exp(-d * d * 4.0) * mix(0.15, 1.0, along) * fade(v.t, 0.05, 0.7);
    let hot = select(mix(v.color, vec3f(1.0), 0.6), vec3f(1.0, 0.85, 0.63), v.kind == SPARK);
    return vec4f(mix(v.color, hot, exp(-d * d * 12.0)) * bright * 1.4, 0.0);
  }
  if (v.kind == ASH) {
    let edge = max(abs(uv.x), abs(uv.y));
    let a = (1.0 - smoothstep(0.55, 1.0, edge)) * 0.55 * fade(v.t, 0.15, 0.75);
    return vec4f(v.color * a, a);
  }
  if (v.kind == FOG) {
    let n = noise(uv * 1.7 + vec2f(v.seed * 9.0, time * 0.25));
    let d = length(uv) + (n - 0.5) * 0.5;
    let a = (1.0 - smoothstep(0.2, 1.0, d)) * 0.22 * fade(v.t, 0.3, 0.6);
    return vec4f(v.color * a, a);
  }
  let r = length(uv);
  let ring = 1.0 / 1.75;
  let pulse = 0.82 + 0.18 * sin(time * (3.0 + v.seed * 2.0) + v.seed * 40.0);
  // Not at the bottom of the ring, where the member's score pill overlaps it (see the GLSL)
  let glow = select(exp(-max(r - ring, 0.0) / (1.0 - ring) * 3.5) * (1.0 - smoothstep(0.9, 1.0, r)), 0.0, r < ring * 0.96)
    * smoothstep(-0.36, -0.12, uv.y);
  return vec4f(v.color * glow * pulse, 0.0);
}`;
