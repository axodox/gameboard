import { FrameUniforms, motion, stride } from './particles';

/*
 * The motion of the particles on the CPU, for the 2D fallback: the same as the update shaders (`shaders.ts`).
 */

function hash(x: number, y: number): number {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/** Smooth value noise from 0 to 1. */
export function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const bottom = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * ux;
  const top = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * ux;
  return bottom + (top - bottom) * uy;
}

/**
 * The wind at a point (px/s): diagonally upwards towards the center of the screen (`width` wide), with a curl noise
 * swirl which is strongest in the middle, where the two sides meet.
 */
export function wind(x: number, y: number, time: number, width: number): [number, number] {
  const toward = Math.min(1, Math.max(-1, (width / 2 - x) / (width / 2)));
  const swirl = 50 + 70 * (1 - Math.abs(toward));
  const px = x / 260 + time * 0.07;
  const py = y / 260 - time * 0.05;
  const dx = noise(px + 0.1, py) - noise(px - 0.1, py);
  const dy = noise(px, py + 0.1) - noise(px, py - 0.1);
  return [toward * 90 + (dy / 0.2) * swirl, -55 + (-dx / 0.2) * swirl];
}

/** Moves the live particles of `state` by `dt` and ages every one. */
export function simulate(state: Float32Array, { dt, time, width }: FrameUniforms): void {
  for (let at = 0; at < state.length; at += stride) {
    if (state[at + 4] < state[at + 5]) {
      const [rise, drag, follow] = motion[state[at + 7]];
      const [windX, windY] = wind(state[at], state[at + 1], time, width);
      const vx = state[at + 2];
      const vy = state[at + 3];
      state[at + 2] = vx + (-vx * drag + (windX - vx) * follow) * dt;
      state[at + 3] = vy + (-rise - vy * drag + (windY - vy) * follow) * dt;
      state[at] += state[at + 2] * dt;
      state[at + 1] += state[at + 3] * dt;
    }
    state[at + 4] += dt;
  }
}
