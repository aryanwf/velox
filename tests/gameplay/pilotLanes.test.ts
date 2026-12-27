import { describe, expect, it } from 'vitest';
import type { Body } from '../../src/game/contact';
import { Pilot } from '../../src/game/pilot';

const FOUR = [-7.2, -3.6, 0, 3.6];
const FIVE = [...FOUR, 7.2];

/** Drives past s = 0 at a steady speed, following the pilot sideways without any inertia. */
function drivePast(lanesAt: (s: number) => readonly number[], x: number): number[] {
  const pilot = new Pilot({ pace: 80, caution: 0.65, skill: 0.6 }, { lanes: lanesAt, speed: () => 80 });
  const self = { s: -120, x, yaw: 0, speed: 80, vx: 0, halfLength: 2.3, halfWidth: 1 } as Body;
  pilot.reset(self.s, self.x);
  const seen: number[] = [];
  for (let i = 0; i < 360; i++) {
    const { across } = pilot.drive(self, []);
    seen.push(across!);
    self.x += across! / 120;
    self.s += self.speed / 120;
  }
  return [...seen, self.x];
}

describe('pilot where the number of lanes changes', () => {
  it('leaves a lane that ends', () => {
    const steps = drivePast((s) => (s < 0 ? FIVE : FOUR), 7.2);
    expect(steps.every(Number.isFinite)).toBe(true);
    expect(steps.at(-1)).toBeLessThan(4.5);
  });

  it('keeps going where a lane opens', () => {
    expect(drivePast((s) => (s < 0 ? FOUR : FIVE), 3.6).every(Number.isFinite)).toBe(true);
  });
});
