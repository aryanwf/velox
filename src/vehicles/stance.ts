import { Euler, Quaternion, Vector3, type Object3D } from 'three';

const euler = new Euler();
const body = new Quaternion();
const up = new Vector3();

/** Body motion as the physics gives it: see VehicleState in src/core/types.ts. */
export interface BodyMotion {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  readonly bob: number;
}

/**
 * Stands a car on a road that climbs by `grade` (metres per metre) and is banked by `bank` (radians, + lowers the right).
 * `x` and `z` are its place on the road. The physics moves in the plane of the road, so its roll, pitch and heave are
 * measured from that plane. Kerbs and ruts reach the car through WheelState.travel and must not be added here.
 */
export function standOnRoad(car: Object3D, x: number, z: number, grade: number, bank: number, motion: BodyMotion): void {
  car.quaternion.setFromEuler(euler.set(Math.atan(grade), 0, -bank, 'XYZ'));
  up.set(0, 1, 0).applyQuaternion(car.quaternion);
  car.position.set(x, -Math.tan(bank) * x, z).addScaledVector(up, motion.bob);
  car.quaternion.multiply(body.setFromEuler(euler.set(motion.pitch, motion.yaw, -motion.roll, 'YXZ')));
}
