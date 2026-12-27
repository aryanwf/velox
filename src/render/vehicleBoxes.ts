import { Vector4 } from 'three';
import { SIM_DT } from '../core/config';
import { lerpState, type FrameInfo, type VehicleSpec, type VehicleState } from '../core/types';
import { HERO_SPEC, TRAFFIC_SPECS } from '../core/vehicleSpecs';
import type { RoadSpace } from '../core/space';

/** Hero first, then traffic. The simulation has 13 cars. */
export const MAX_VEHICLES = 16;

/** Where every vehicle is, for effects that need it per pixel or per particle. As drawn, on the curve. */
export class VehicleBoxes {
  count = 0;
  /** x, z, sine and cosine of the yaw. */
  readonly place = Array.from({ length: MAX_VEHICLES }, () => new Vector4());
  /** Height of the road under it, as drawn. */
  readonly groundY = new Float32Array(MAX_VEHICLES);
  /** Half width, height, half length, m/s along the road. */
  readonly size = Array.from({ length: MAX_VEHICLES }, () => new Vector4());
  /** Half the track width, front and rear axle along the car (+ is back), ground clearance. */
  readonly wheels = Array.from({ length: MAX_VEHICLES }, () => new Vector4());

  update(frame: FrameInfo, space: RoadSpace): void {
    this.count = 0;
    const add = (v: VehicleState, spec: VehicleSpec) => {
      if (this.count >= MAX_VEHICLES) return;
      const { s, x, yaw } = lerpState(v, frame.alpha);
      const at = { x, y: 0, z: space.toZ(s) };
      const turned = yaw - space.place(at);
      this.place[this.count]!.set(at.x, at.z, Math.sin(turned), Math.cos(turned));
      this.groundY[this.count] = at.y;
      this.size[this.count]!.set(spec.width / 2, spec.height, spec.length / 2, v.speed);
      const [front, , rear] = spec.pods;
      this.wheels[this.count]!.set(Math.abs(front![0]), front![2], rear![2], spec.hoverHeight);
      this.count++;
    };
    const { player, traffic } = frame.sim;
    add(player, HERO_SPEC);
    for (const car of traffic) add(car, TRAFFIC_SPECS[car.type]!);
  }
}

/** Sideways speed in m/s, + is right. */
export const sideways = (v: VehicleState): number => (v.x - v.prevX) / SIM_DT;
