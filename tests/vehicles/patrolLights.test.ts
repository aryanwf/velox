import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo } from '../../src/core/types';
import { TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { createPlayerState, createRivalState } from '../../src/game/racer';
import { VehicleBoxes } from '../../src/render/vehicleBoxes';
import { LIT_VEHICLES, VehicleLights } from '../../src/render/vehicleLights';

/** The headlight pools on the road with patrol cars at these distances from the player. */
function pools(distances: readonly number[], wrecked = false) {
  const s = 400;
  const at = (v: object, place: number) => Object.assign(v, { s: place, prevS: place, speed: 40 });
  const player = at(createPlayerState(), s);
  const rivals = distances.map((d, i) => at(createRivalState(i, { name: `Unit ${i}`, kind: 'police', style: { pace: 50, caution: 1, skill: 0.6 } }), s + d));
  for (const rival of rivals) Object.assign(rival, { wrecked });
  const space = new RoadSpace(loadTrack('boulevard'));
  space.recentre(s);
  space.follow(s);
  const boxes = new VehicleBoxes();
  boxes.update({ time: 0, dt: 0, alpha: 1, sim: { player, rivals, traffic: [] } } as unknown as FrameInfo, space, new Vector3(0, 2, space.toZ(s - 6)));
  const lights = new VehicleLights();
  lights.update(boxes);
  return lights.shine.slice(1).filter(({ z }) => z > 0);
}

describe('headlights of patrol cars', () => {
  it('light the road, from the nose of the patrol car itself', () => {
    const [shine] = pools([-20]);
    const { length, width } = TRAFFIC_SPECS.find(({ name }) => name === 'police')!;
    expect(shine!.x).toBe(width / 2);
    expect(shine!.y).toBe(length / 2);
    expect(shine!.z).toBeGreaterThan(0.5);
  });

  it('go out with a wreck', () => {
    expect(pools([-20], true)).toEqual([]);
  });

  it('cost the same however many there are', () => {
    expect(pools([-12, -20, -28, 15, 30, 45, 60]).length).toBeLessThan(LIT_VEHICLES);
  });
});
