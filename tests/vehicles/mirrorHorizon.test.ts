import { expect, it } from 'vitest';
import { COCKPIT_MIRRORS } from '../../src/vehicles/cockpit';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

it('never has the mirrors ask the street for a direction below the horizon, which is drawn dark', () => {
  // The two expressions of the shader, which read the same in JavaScript.
  const down = /float down = (.+);/.exec(COCKPIT_MIRRORS)![1]!;
  const up = /vec3 toStreet = nsrStraighten\(normalize\(vec3\(behind\.x, (.+), behind\.z\)\)\);/.exec(COCKPIT_MIRRORS)![1]!;
  const elevation = new Function('behind', 'mix', 'smoothstep', 'max', `const down = ${down}; return ${up};`) as (...args: unknown[]) => number;
  for (let y = -0.1; y <= 0.1; y += 0.0001) {
    expect(elevation({ y }, mix, smoothstep, Math.max), `looking ${y.toFixed(4)} up`).toBeGreaterThanOrEqual(0);
  }
});
