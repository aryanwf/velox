import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/events';
import { Rng } from '../../src/core/rng';
import { loadTrack, TRACKS } from '../../src/core/tracks';
import { HIGHWAY_TRAFFIC_WEIGHTS, TRAFFIC_SPECS, TRAFFIC_WEIGHTS } from '../../src/core/vehicleSpecs';
import { Traffic } from '../../src/game/traffic';

const names = (trackId: string) => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 12; seed++) {
    const street = new Traffic(new EventBus(), loadTrack(trackId));
    street.reset(new Rng(seed), 30, 200);
    for (const car of street.cars) seen.add(TRAFFIC_SPECS[car.type]!.name);
  }
  return seen;
};

describe('Long vehicles', () => {
  it('drive on the highway only, and police never as ordinary traffic', () => {
    const highway = names('varnmoor');
    for (const name of ['lorry', 'coach', 'pickup']) expect(highway).toContain(name);
    expect(highway).not.toContain('bus');
    for (const id of Object.keys(TRACKS)) {
      const seen = names(id);
      expect(seen).not.toContain('police');
      if (TRACKS[id]!.map !== 'highway') for (const name of ['lorry', 'coach']) expect(seen, id).not.toContain(name);
    }
  });

  it('are as common among the traffic as before the new vehicles', () => {
    const heavy = (weights: readonly number[]) => weights.reduce((sum, w, i) => sum + (TRAFFIC_SPECS[i]!.mass > 5000 ? w : 0), 0) / weights.reduce((a, b) => a + b, 0);
    expect(TRAFFIC_WEIGHTS).toHaveLength(TRAFFIC_SPECS.length);
    expect(HIGHWAY_TRAFFIC_WEIGHTS).toHaveLength(TRAFFIC_SPECS.length);
    expect(heavy(TRAFFIC_WEIGHTS)).toBeCloseTo(2 / 17.55, 3);
    expect(heavy(HIGHWAY_TRAFFIC_WEIGHTS)).toBeCloseTo(5 / 20.5, 3);
  });

  it('a loaded tow truck is in no more of a hurry than a lorry', () => {
    const tow = TRAFFIC_SPECS.findIndex((spec) => spec.name === 'towtruck');
    let seen = 0;
    for (let seed = 0; seed < 60; seed++) {
      const street = new Traffic(new EventBus(), loadTrack('varnmoor'));
      street.reset(new Rng(seed), 30, 200);
      for (const car of street.cars.filter((c) => c.type === tow)) {
        seen++;
        expect(car.speed).toBeLessThan(25);
        // The slow side of the motorway.
        expect(car.lane).toBeGreaterThanOrEqual(2);
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('start with room to the next vehicle in their lane', () => {
    for (let seed = 0; seed < 40; seed++) {
      const street = new Traffic(new EventBus(), loadTrack('varnmoor'));
      street.reset(new Rng(seed), 30, 200);
      for (const a of street.cars) {
        for (const b of street.cars) {
          if (a === b || a.lane !== b.lane || b.s < a.s) continue;
          expect(b.s - a.s - a.halfLength - b.halfLength, `${a.spec.name} and ${b.spec.name}`).toBeGreaterThan(5);
        }
      }
    }
  });
});