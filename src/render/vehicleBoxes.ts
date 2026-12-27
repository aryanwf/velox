import { Vector4, type Vector3 } from 'three';
import { SIM_DT } from '../core/config';
import { lerpState, type FrameInfo, type VehicleSpec, type VehicleState } from '../core/types';
import { HERO_SPEC, TRAFFIC_SPECS } from '../core/vehicleSpecs';
import type { RoadSpace } from '../core/space';

export const MAX_VEHICLES = 16;
/** Cars behind the camera matter less, but their lamps still shine past it. */
const BEHIND = 3;

/** Where the vehicles nearest the camera are, for effects that need it per pixel or per particle. As drawn, on the curve. */
export class VehicleBoxes {
  count = 0;
  /**
   * Who has each place: the player always the first. The others keep theirs for as long as they are near enough, so that
   * what depends on the place, such as the spray, does not jump.
   */
  readonly states: (VehicleState | null)[] = Array.from({ length: MAX_VEHICLES }, () => null);
  private readonly near: { state: VehicleState; spec: VehicleSpec; distance: number }[] = [];
  /** x, z, sine and cosine of the yaw. */
  readonly place = Array.from({ length: MAX_VEHICLES }, () => new Vector4());
  /** Height of the road under it, as drawn. */
  readonly groundY = new Float32Array(MAX_VEHICLES);
  /** Half width, height, half length, m/s along the road. */
  readonly size = Array.from({ length: MAX_VEHICLES }, () => new Vector4());
  /** Half the track width, front and rear axle along the car (+ is back), ground clearance. */
  readonly wheels = Array.from({ length: MAX_VEHICLES }, () => new Vector4());

  update(frame: FrameInfo, space: RoadSpace, camera: Vector3): void {
    const { player, traffic } = frame.sim;
    const { near, states } = this;
    near.length = 0;
    const cameraS = space.originS - camera.z;
    for (const state of traffic) {
      const ahead = state.s - cameraS;
      near.push({ state, spec: TRAFFIC_SPECS[state.type]!, distance: ahead < 0 ? -ahead * BEHIND : ahead });
    }
    if (near.length >= MAX_VEHICLES) near.sort((a, b) => a.distance - b.distance).length = MAX_VEHICLES - 1;

    this.put(0, player, HERO_SPEC, frame.alpha, space);
    for (let slot = 1; slot < MAX_VEHICLES; slot++) {
      if (!near.some(({ state }) => state === states[slot])) this.clear(slot);
    }
    this.count = 1;
    for (const { state, spec } of near) {
      let slot = states.indexOf(state, 1);
      if (slot < 0) slot = states.indexOf(null, 1);
      this.put(slot, state, spec, frame.alpha, space);
      this.count = Math.max(this.count, slot + 1);
    }
  }

  private put(slot: number, v: VehicleState, spec: VehicleSpec, alpha: number, space: RoadSpace): void {
    const { s, x, yaw } = lerpState(v, alpha);
    const at = { x, y: 0, z: space.toZ(s) };
    const turned = yaw - space.place(at);
    this.states[slot] = v;
    this.place[slot]!.set(at.x, at.z, Math.sin(turned), Math.cos(turned));
    this.groundY[slot] = at.y;
    this.size[slot]!.set(spec.width / 2, spec.height, spec.length / 2, v.speed);
    const [front, , rear] = spec.wheels;
    this.wheels[slot]!.set(Math.abs(front!.position[0]), front!.position[2], rear!.position[2], spec.hoverHeight);
  }

  /** An empty place lies where nothing is drawn. */
  private clear(slot: number): void {
    this.states[slot] = null;
    this.place[slot]!.set(1e5, 1e5, 0, 1);
    this.size[slot]!.set(0, 0, 0, 0);
  }
}

/** Sideways speed in m/s, + is right. */
export const sideways = (v: VehicleState): number => (v.x - v.prevX) / SIM_DT;
