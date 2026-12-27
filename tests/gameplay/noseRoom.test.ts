import { describe, expect, it } from 'vitest';
import { loadTrack } from '../../src/core/tracks';
import { TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { CARS, PATROL_CAR } from '../../src/game/car/cars';
import { NOSE } from '../../src/game/chaseCamera';
import type { Body } from '../../src/game/contact';
import { roomAtNose } from '../../src/game/noseRoom';

const track = loadTrack('lantern-mile');
const S = 60;
const body = (halfLength: number, halfWidth: number, s = S, x = 0, yaw = 0): Body => ({ s, x, yaw, speed: 0, vx: 0, yawRate: 0, mass: 1400, inertia: 2000, halfLength, halfWidth });
const own = CARS.map(({ spec }) => [spec.name, spec.halfLength, spec.halfWidth] as const);
const others = [...own, [PATROL_CAR.name, PATROL_CAR.halfLength, PATROL_CAR.halfWidth] as const, ...TRAFFIC_SPECS.map((v) => [v.name, v.length / 2, v.width / 2] as const)];

describe('The camera at the bumper', () => {
  it('stays out of the car ahead, whichever it is, and glides back as the gap closes', () => {
    for (const [name, length, width] of own) for (const [other, l, w] of others) {
      const me = body(length, width);
      const eye = length + NOSE;
      let last = 0;
      for (let gap = 1.5; gap >= -0.2; gap -= 0.01) {
        const back = roomAtNose(track, me, [me, body(l, w, S + length + l + gap)], eye);
        const free = gap - NOSE + back;
        expect(free, `${name} behind ${other}, gap ${gap.toFixed(2)}`).toBeGreaterThan(0.3);
        if (gap > 0.5) expect(back).toBe(0);
        // Never faster than the cars themselves.
        expect(Math.abs(back - last)).toBeLessThan(0.0101);
        last = back;
      }
    }
  });

  it('comes in gently when a car cuts in, also at an angle, and ignores those beside and behind', () => {
    const me = body(2.3, 1);
    for (const yaw of [0, 0.4, -0.4]) {
      let last: number | null = null;
      for (let x = 3.5; x >= 0; x -= 0.01) {
        const back = roomAtNose(track, me, [me, body(8, 1.27, S + 2.3 + 8 * Math.cos(yaw) + 1.27 * Math.abs(Math.sin(yaw)) + 0.02, x, yaw)], 2.35);
        if (last !== null) expect(Math.abs(back - last), `at ${x.toFixed(2)}, turned ${yaw}`).toBeLessThan(0.04);
        last = back;
      }
      // Turned, the corner of the lorry that is nearest stands far to the side.
      if (yaw === 0) expect(last!).toBeGreaterThan(0.3);
    }
    expect(roomAtNose(track, me, [me, body(2.3, 1, S + 0.5, 2.1), body(2.3, 1, S - 4.7), body(8, 1.27, S + 6, -2.4)], 2.35)).toBe(0);
  });

  it('keeps out of the wall too', () => {
    for (const side of [-1, 1] as const) {
      const wall = track.edge(S, side) + side * track.runoff;
      for (const turn of [0.3, 0.8, 1.4]) {
        const yaw = -side * turn;
        // Nose at the wall.
        const x = wall - side * (2.3 * Math.sin(turn) + 1 * Math.cos(turn));
        const at = roomAtNose(track, body(2.3, 1, S, x, yaw), [], 2.35);
        const eyeX = x + side * Math.sin(turn) * (2.35 - at);
        expect(side * (wall - eyeX), `turned ${turn}`).toBeGreaterThan(0.2);
        expect(roomAtNose(track, body(2.3, 1, S, x - side * 1.5, yaw), [], 2.35)).toBe(0);
      }
    }
    expect(roomAtNose(track, body(2.3, 1, S, 3, 0), [], 2.35)).toBe(0);
  });
});
