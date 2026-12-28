import { TURNING_BACK } from '../contact';

const G = 9.81;
/** Seconds for which a car finds its feet after a hit from another one, and over how many of the last it lets go. */
export const SETTLE_TIME = 1.5;
const FADE = 0.5;
/** Angle between nose and travel that is left alone, radians, and the turn rate per radian beyond it that brings the nose round. */
const FREE = 0.06;
const ALIGN = 2.5;
/** Share of what the tyres can hold that the driver may still turn the car with, on top of the road's own bend. */
const STEERED = 0.6;
/** How fast rotation beyond that dies away, 1/s. */
const RATE = 8;

/**
 * The turn rate of a car that was hit `SETTLE_TIME - left` seconds ago: rotation that neither the road nor the driver
 * asks for dies away, and the nose comes round to where the car is going. `u` and `w` are its speeds along the nose and
 * to its right, `bend` the road's curvature, `grip` the friction under it and `soft` how much help it gets, 0..1.
 */
export function settledTurn(yawRate: number, dt: number, left: number, soft: number, yaw: number, u: number, w: number, bend: number, grip: number): number {
  const slip = Math.atan2(w, Math.max(4, u));
  const aim = -bend * Math.max(0, u) - (u > 0 ? Math.sign(slip) * Math.max(0, Math.abs(slip) - FREE) * ALIGN : 0);
  const spare = (STEERED * grip * G) / Math.max(8, Math.abs(u));
  const excess = yawRate - aim;
  // Turning back towards the road is what is wanted, and in a hit from the side it takes the car away from the other one.
  if (Math.sign(excess) * yaw <= -TURNING_BACK) return yawRate;
  const over = Math.sign(excess) * Math.max(0, Math.abs(excess) - spare);
  return yawRate - over * Math.min(1, dt * RATE * soft * Math.min(1, left / FADE));
}
