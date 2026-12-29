import { Vector4, type Vector3 } from 'three';
import { SIM_DT } from '../core/config';
import { lerpState, type FrameInfo, type ParkedVehicle, type VehicleSpec, type VehicleState } from '../core/types';
import type { VehicleModelId } from '../core/vehicleConfig';
import { PLAYER_SPECS, TRAFFIC_SPECS } from '../core/vehicleSpecs';
import type { RoadSpace } from '../core/space';

/** The player, and the vehicles nearest the camera. */
export const MAX_VEHICLES = 24;
/** Cars behind the camera matter less, but their lamps still shine past it. */
const BEHIND = 3;
/** Metres to which parked vehicles get shade. They only take places that no moving one needs. */
const PARKED_REACH = 60;
/** World lowers parked vehicles by this share of their clearance. */
const PARKED_SAG = 0.7;
/** Patrol cars are drawn as this, whatever car their physics and config name. */
const PATROL = TRAFFIC_SPECS.find(({ name }) => name === 'police')!;

interface Candidate {
  key: object;
  /** Null for a parked one. */
  state: VehicleState | null;
  parked: ParkedVehicle | null;
  spec: VehicleSpec;
  distance: number;
}

const candidate = (): Candidate => ({ key: PATROL, state: null, parked: null, spec: PATROL, distance: 0 });
const HERE = { s: 0, x: 0, yaw: 0 };
const AT = { x: 0, y: 0, z: 0 };

/** Where the vehicles nearest the camera are, for effects that need it per pixel or per particle. As drawn, on the curve. */
export class VehicleBoxes {
  /** Places in use, empty ones between them included. */
  count = 0;
  /** Set once; its contents change as the street is refilled. */
  parked: readonly ParkedVehicle[] = [];
  /** Set once. It is asked every frame, because the garage can change the car at any time. */
  playerModel: () => VehicleModelId = () => 'h7';
  /** Who drives in each place: the player always in the first. Null for parked vehicles and empty places. */
  readonly states: (VehicleState | null)[] = Array.from({ length: MAX_VEHICLES }, () => null);
  /** x, z, sine and cosine of the yaw. */
  readonly place = Array.from({ length: MAX_VEHICLES }, () => new Vector4(1e5, 1e5, 0, 1));
  /** Height of the ground under it, as drawn. */
  readonly groundY = new Float32Array(MAX_VEHICLES);
  /** Half width, height, half length, m/s along the road. */
  readonly size = Array.from({ length: MAX_VEHICLES }, () => new Vector4());
  /** Half the track width, front and rear axle along the car (+ is back), ground clearance. */
  readonly wheels = Array.from({ length: MAX_VEHICLES }, () => new Vector4());
  /** A vehicle keeps its place while it is near enough, so that what depends on the place, such as the spray, does not jump. */
  private readonly keys: (object | null)[] = Array.from({ length: MAX_VEHICLES }, () => null);
  /** The vehicles that get a place this frame: the first `found` of them, nearest first, moving ones before parked. */
  private readonly chosen: Candidate[] = Array.from({ length: MAX_VEHICLES - 1 }, candidate);
  private found = 0;
  private readonly first = candidate();

  get playerSpec(): VehicleSpec {
    return PLAYER_SPECS[this.playerModel()];
  }

  update(frame: FrameInfo, space: RoadSpace, camera: Vector3): void {
    const { player, traffic, rivals } = frame.sim;
    const cameraS = space.originS - camera.z;
    const away = (s: number) => (s < cameraS ? (cameraS - s) * BEHIND : s - cameraS);
    this.found = 0;
    for (const car of traffic) this.offer(0, car, car, null, TRAFFIC_SPECS[car.type]!, away(car.s));
    // A ghost is see-through and touches nothing.
    for (const rival of rivals) if (rival.kind !== 'ghost' && rival.opacity !== 0) this.offer(0, rival, rival, null, rival.kind === 'police' ? PATROL : PLAYER_SPECS[rival.config.model], away(rival.s));
    const moving = this.found;
    for (const car of this.parked) {
      const distance = away(car.s);
      if (distance < PARKED_REACH) this.offer(moving, car, null, car, TRAFFIC_SPECS[car.type]!, distance);
    }

    const { keys, first, found } = this;
    first.key = first.state = player;
    first.spec = this.playerSpec;
    this.put(0, first, frame.alpha, space);
    for (let slot = 1; slot < MAX_VEHICLES; slot++) if (keys[slot] && !this.isChosen(keys[slot]!)) this.clear(slot);
    this.count = 1;
    for (let i = 0; i < found; i++) {
      const one = this.chosen[i]!;
      let slot = keys.indexOf(one.key, 1);
      if (slot < 0) slot = keys.indexOf(null, 1);
      this.put(slot, one, frame.alpha, space);
      this.count = Math.max(this.count, slot + 1);
    }
  }

  /**
   * Puts a vehicle among the chosen ones, behind those from `start` on that are as near or nearer; the furthest drops
   * out of a full list. The same order as sorting all of them, without a list made anew every frame.
   */
  private offer(start: number, key: object, state: VehicleState | null, parked: ParkedVehicle | null, spec: VehicleSpec, distance: number): void {
    const { chosen } = this;
    let at = this.found;
    while (at > start && chosen[at - 1]!.distance > distance) at--;
    if (at === chosen.length) return;
    // The entry that is free, or drops out, is used for the new one.
    const last = Math.min(this.found, chosen.length - 1);
    const entry = chosen[last]!;
    for (let i = last; i > at; i--) chosen[i] = chosen[i - 1]!;
    chosen[at] = entry;
    entry.key = key;
    entry.state = state;
    entry.parked = parked;
    entry.spec = spec;
    entry.distance = distance;
    this.found = last + 1;
  }

  private isChosen(key: object): boolean {
    for (let i = 0; i < this.found; i++) if (this.chosen[i]!.key === key) return true;
    return false;
  }

  private put(slot: number, { key, state, parked, spec }: Candidate, alpha: number, space: RoadSpace): void {
    const { s, x, yaw } = state ? lerpState(state, alpha, HERE) : parked!;
    const at = AT;
    at.x = x;
    at.y = parked ? parked.y + PARKED_SAG * spec.hoverHeight : 0;
    at.z = space.toZ(s);
    const turned = yaw - space.place(at);
    this.keys[slot] = key;
    this.states[slot] = state;
    this.place[slot]!.set(at.x, at.z, Math.sin(turned), Math.cos(turned));
    this.groundY[slot] = at.y;
    this.size[slot]!.set(spec.width / 2, spec.height, spec.length / 2, state?.speed ?? 0);
    const front = spec.wheels[0]!;
    const rear = spec.wheels[2]!;
    this.wheels[slot]!.set(Math.abs(front.position[0]), front.position[2], rear.position[2], spec.hoverHeight);
  }

  /** An empty place lies where nothing is drawn. */
  private clear(slot: number): void {
    this.keys[slot] = this.states[slot] = null;
    this.place[slot]!.set(1e5, 1e5, 0, 1);
    this.size[slot]!.set(0, 0, 0, 0);
  }
}

/** Sideways speed in m/s, + is right. */
export const sideways = (v: VehicleState): number => (v.x - v.prevX) / SIM_DT;
