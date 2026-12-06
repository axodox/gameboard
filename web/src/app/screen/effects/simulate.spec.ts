import { particle } from '../../../testing/effects';
import { Kind, stride, writeParticle } from './particles';
import { noise, simulate, wind } from './simulate';

describe('simulate', () => {
  it('has smooth noise from 0 to 1', () => {
    for (let i = 0; i < 50; i++) {
      const value = noise(i * 0.37, i * 0.73);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(noise(3.5, 1.25) - noise(3.501, 1.25))).toBeLessThan(0.01);
  });

  it('blows diagonally upwards towards the center', () => {
    // Averaged over the swirl: the base wind is 90 px/s towards the center, 55 px/s up
    const average = (x: number) => {
      let sum = [0, 0];
      for (let i = 0; i < 200; i++) {
        const [wx, wy] = wind(x, i * 37, i * 0.5, 1920);
        sum = [sum[0] + wx / 200, sum[1] + wy / 200];
      }
      return sum;
    };
    const [leftX, leftY] = average(0);
    const [rightX, rightY] = average(1920);
    expect(leftX).toBeGreaterThan(40);
    expect(rightX).toBeLessThan(-40);
    expect(leftY).toBeLessThan(0);
    expect(rightY).toBeLessThan(0);
  });

  it('moves the live particles and ages every one', () => {
    const state = new Float32Array(stride * 3);
    writeParticle(state, 0, particle({ kind: Kind.flame, x: 100, y: 1000, vx: 0, vy: -100 }));
    // A halo does not move
    writeParticle(state, 1, particle({ kind: Kind.halo, x: 100, y: 500, vx: 0, vy: 0 }));
    // A dead one only ages
    writeParticle(state, 2, particle({ x: 7, y: 8, life: 1 }), 2);
    simulate(state, { dt: 0.1, time: 3, width: 1920, height: 1080, clear: new Float32Array(8) });
    // The flame rose and was blown to the right
    expect(state[1]).toBeLessThan(990);
    expect(state[0]).toBeGreaterThan(100);
    expect(state[4]).toBeCloseTo(0.1, 6);
    expect([state[stride], state[stride + 1]]).toEqual([100, 500]);
    expect([state[2 * stride], state[2 * stride + 1], state[2 * stride + 4]]).toEqual(
      [7, 8, 2.1].map(Math.fround),
    );
  });
});
