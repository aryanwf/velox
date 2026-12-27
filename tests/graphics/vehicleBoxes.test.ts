import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { RoadSpace } from '../../src/core/space';
import type { FrameInfo, ParkedVehicle, RivalState, TrafficCarState } from '../../src/core/types';
import { defaultVehicleConfig, type VehicleModelId } from '../../src/core/vehicleConfig';
import { createPlayerState, createRivalState } from '../../src/game/racer';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import { MAX_VEHICLES, VehicleBoxes } from '../../src/render/vehicleBoxes';

const space = { originS: 0, toZ: (s: number) => -s, place: () => 0 } as unknown as RoadSpace;
const camera = new Vector3(0, 2, 6);
const at = <T extends { s: number; prevS: number }>(car: T, s: number): T => Object.assign(car, { s, prevS: s });
const car = (s: number) => at({ ...createPlayerState(), id: s, type: 0, variant: 0 } as unknown as TrafficCarState, s);
const rival = (s: number, kind: RivalState['kind'] = 'racer') => at(createRivalState(s, { name: 'x', kind, config: defaultVehicleConfig() } as Parameters<typeof createRivalState>[1]), s);
const frame = (traffic: TrafficCarState[], rivals: RivalState[] = []) =>
  ({ alpha: 1, sim: { player: at(createPlayerState(), 0), traffic, rivals } }) as unknown as FrameInfo;

describe('vehicle boxes', () => {
  it('takes the nearest vehicles whatever their order, opponents included, but no ghosts', () => {
    const boxes = new VehicleBoxes();
    const near = rival(8);
    const ghost = rival(5, 'ghost');
    const far = Array.from({ length: 40 }, (_, i) => car(500 - i * 10));
    boxes.update(frame(far, [near, ghost]), space, camera);
    expect(boxes.count).toBe(MAX_VEHICLES);
    expect(boxes.states).toContain(near);
    expect(boxes.states).not.toContain(ghost);
    expect(boxes.states).toContain(far.at(-1));
    expect(boxes.states).not.toContain(far[0]);
  });

  it('gives parked vehicles only the places that are left', () => {
    const boxes = new VehicleBoxes();
    boxes.parked = Array.from({ length: 30 }, (_, i): ParkedVehicle => ({ s: i, x: 8, y: 0, yaw: 0, type: 0, variant: 0 }));
    const traffic = [car(200), car(300)];
    boxes.update(frame(traffic), space, camera);
    for (const one of traffic) expect(boxes.states).toContain(one);
    expect(boxes.count).toBe(MAX_VEHICLES);
  });

  it('has the size and axles of the car that the player and each opponent drive', () => {
    const boxes = new VehicleBoxes();
    let model: VehicleModelId = 'h7';
    boxes.playerModel = () => model;
    const hatch = at(Object.assign(rival(8), { config: defaultVehicleConfig('hatch') }), 8);
    const measures = (slot: number) => [boxes.size[slot]!.x * 2, boxes.size[slot]!.z * 2, boxes.wheels[slot]!.y, boxes.wheels[slot]!.z];
    const expected = (id: VehicleModelId) => {
      const { width, length, wheels } = PLAYER_SPECS[id];
      return [width, length, wheels[0]!.position[2], wheels[2]!.position[2]];
    };
    for (model of ['h7', 'hatch'] as const) {
      boxes.update(frame([], [hatch]), space, camera);
      expect(measures(0)).toEqual(expected(model));
      expect(measures(boxes.states.indexOf(hatch))).toEqual(expected('hatch'));
    }
  });

  it('keeps a vehicle in its place while others come and go', () => {
    const boxes = new VehicleBoxes();
    const [a, b, c] = [car(10), car(20), car(30)];
    boxes.update(frame([a, b, c]), space, camera);
    const slot = boxes.states.indexOf(c);
    boxes.update(frame([c, b]), space, camera);
    expect(boxes.states.indexOf(c)).toBe(slot);
    expect(boxes.states).not.toContain(a);
  });
});
