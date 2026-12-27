import { Object3D, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { standOnRoad } from '../../src/vehicles/stance';

const still = { yaw: 0, pitch: 0, roll: 0, bob: 0 };

/** Where a point of the car ends up. */
function at(car: Object3D, x: number, y: number, z: number): Vector3 {
  car.updateMatrixWorld(true);
  return car.localToWorld(new Vector3(x, y, z));
}

test('all four tyres stay on a banked climb, whichever way the car points', () => {
  const grade = 0.12;
  const bank = 0.2;
  const road = (p: Vector3, z0: number) => -Math.tan(bank) * p.x - grade * (p.z - z0);
  for (const yaw of [0, 0.4, -1.2, Math.PI]) {
    const car = new Object3D();
    standOnRoad(car, 3, -50, grade, bank, { ...still, yaw });
    for (const [x, z] of [[-0.85, -1.4], [0.85, -1.4], [-0.8, 1.3], [0.8, 1.3]] as const) {
      const p = at(car, x, 0, z);
      // The slope runs along the road; tilting twice instead of shearing costs a few millimetres at this steepness.
      expect(Math.abs(p.y - road(p, -50))).toBeLessThan(0.02);
    }
  }
});

test('signs: a climb lifts the nose, banking lowers the right, and body motion adds to both', () => {
  const car = new Object3D();
  standOnRoad(car, 0, 0, 0.1, 0, still);
  expect(at(car, 0, 0, -2).y).toBeGreaterThan(0.1);
  standOnRoad(car, 0, 0, 0, 0.1, still);
  expect(at(car, 1, 0, 0).y).toBeLessThan(-0.05);
  standOnRoad(car, 0, 0, 0, 0.1, { ...still, roll: 0.05 });
  expect(at(car, 1, 0, 0).y).toBeCloseTo(-Math.sin(0.15), 5);
});
