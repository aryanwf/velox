import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { LANE_SPEED, planConvoy, shareOf } from '../../src/world/highway/oncoming';

const LAP = 21_376;
const lanes = LANE_SPEED.map((_, lane) => planConvoy(lane, LAP, new Rng(3).fork('lane', lane)));
const heavy = (type: number) => TRAFFIC_SPECS[type]!.mass > 5000;

describe('oncoming traffic', () => {
  it('keeps trucks and buses out of the fast lanes', () => {
    expect(lanes[0]!.some((car) => heavy(car.type)) || lanes[1]!.some((car) => heavy(car.type))).toBe(false);
    expect(lanes[3]!.filter((car) => heavy(car.type)).length).toBeGreaterThan(20);
  });

  it('never overlaps, also where the lap meets itself', () => {
    for (const convoy of lanes) {
      convoy.forEach((car, i) => {
        const next = convoy[i + 1] ?? { ...convoy[0]!, s: convoy[0]!.s + LAP };
        expect(next.s - car.s).toBeGreaterThan((TRAFFIC_SPECS[car.type]!.length + TRAFFIC_SPECS[next.type]!.length) / 2);
      });
    }
  });

  it('has no patrol cars in it', () => {
    expect(lanes.flat().some((car) => TRAFFIC_SPECS[car.type]!.name === 'police')).toBe(false);
  });

  it('finds room for types that do not exist yet', () => {
    expect(shareOf({ name: 'new lorry', mass: 30_000 })[0]).toBe(0);
    expect(shareOf({ name: 'new lorry', mass: 30_000 })[3]).toBeGreaterThan(0);
    expect(shareOf({ name: 'new pickup', mass: 2200 }).every((share) => share > 0)).toBe(true);
  });
});
