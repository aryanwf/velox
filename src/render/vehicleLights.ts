import { Vector4 } from 'three';
import type { VehicleState } from '../core/types';
import type { VehicleBoxes } from './vehicleBoxes';

/** Vehicles whose lights fall on the road: the player and the nearest others. */
export const LIT_VEHICLES = 6;
/** Tail lamps as a share of full brake lights. */
const TAIL = 0.07;

/** The lamps of a wreck fail or stutter: too little to light the road, and its place is free for another car. */
const isWreck = (state: VehicleState): boolean => 'wrecked' in state && state.wrecked === true;

/** Headlight pools and the red glow behind each car, computed in the surface shaders. Real lights are too few for this. */
export class VehicleLights {
  /** x, z, sine and cosine of the yaw. */
  readonly place = Array.from({ length: LIT_VEHICLES }, () => new Vector4());
  /** Half width, half length, headlight and tail light strength. */
  readonly shine = Array.from({ length: LIT_VEHICLES }, () => new Vector4());
  /** Height of the road under it. */
  readonly ground = new Float32Array(LIT_VEHICLES);
  private readonly order: number[] = [];

  update(boxes: VehicleBoxes): void {
    const from = boxes.place[0]!;
    const { order } = this;
    order.length = 0;
    // Those just behind still matter: their beams reach past the player.
    for (let i = 1; i < boxes.count; i++) {
      const state = boxes.states[i];
      if (state && !isWreck(state) && boxes.place[i]!.y - from.y < 30) order.push(i);
    }
    const gap = (i: number) => Math.abs(boxes.place[i]!.y - from.y + 12);
    order.sort((a, b) => gap(a) - gap(b));
    // Tail lamps only tint the road; the brake lights are what one notices.
    const tail = (brake: number) => TAIL + (1 - TAIL) * brake * brake * (3 - 2 * brake);
    for (let slot = 0; slot < LIT_VEHICLES; slot++) {
      const i = slot === 0 ? 0 : (order[slot - 1] ?? -1);
      if (i < 0) {
        this.shine[slot]!.set(1, 2, 0, 0);
        continue;
      }
      const v = boxes.states[i]!;
      const { x, z } = boxes.size[i]!;
      // Fades out before a car gives up its slot.
      const near = i === 0 ? 1 : Math.min(1, Math.max(0, (90 - gap(i)) / 30));
      this.place[slot]!.copy(boxes.place[i]!);
      this.ground[slot] = boxes.groundY[i]!;
      this.shine[slot]!.set(x, z, (i === 0 ? 1 : 0.55) * near, tail(Math.min(1, Math.max(0, v.brake))) * near);
    }
  }
}
