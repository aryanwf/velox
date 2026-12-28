/**
 * What another browser needs to draw a car. Gameplay fills and reads it; `src/net/state.ts` puts it on the wire.
 * Nothing here allocates.
 */
import type { Track } from './track';
import type { PlayerState } from './types';

export interface CarState {
  seq: number;
  /** Room time at which the car was there, ms. */
  time: number;
  s: number;
  x: number;
  yaw: number;
  /** m/s along the road, and across it, + right. */
  speed: number;
  lateral: number;
  /** How fast `yaw` changes, rad/s. This is relative to the road, not the body's own turn rate. */
  yawRate: number;
  steer: number;
  throttle: number;
  brake: number;
  roll: number;
  pitch: number;
  bob: number;
  /** Per wheel, 0..1. */
  readonly slip: number[];
  gear: number;
  handbrake: boolean;
  reversing: boolean;
  damage: number;
  /** As PlayerState.hits. */
  readonly hits: number[];
}

export const carState = (): CarState => ({
  seq: 0, time: 0, s: 0, x: 0, yaw: 0, speed: 0, lateral: 0, yawRate: 0, steer: 0, throttle: 0, brake: 0, roll: 0, pitch: 0, bob: 0,
  slip: [0, 0, 0, 0], gear: 1, handbrake: false, reversing: false, damage: 0, hits: [0, 0, 0, 0, 0, 0],
});

export function copyState(from: CarState, to: CarState): void {
  to.seq = from.seq;
  to.time = from.time;
  to.s = from.s;
  to.x = from.x;
  to.yaw = from.yaw;
  to.speed = from.speed;
  to.lateral = from.lateral;
  to.yawRate = from.yawRate;
  to.steer = from.steer;
  to.throttle = from.throttle;
  to.brake = from.brake;
  to.roll = from.roll;
  to.pitch = from.pitch;
  to.bob = from.bob;
  to.gear = from.gear;
  to.handbrake = from.handbrake;
  to.reversing = from.reversing;
  to.damage = from.damage;
  for (let i = 0; i < 4; i++) to.slip[i] = from.slip[i]!;
  for (let i = 0; i < 6; i++) to.hits[i] = from.hits[i]!;
}

/** Fills `out` from the player's car. `lateral` and `bodyYawRate` are Car.vx and Car.yawRate. `seq` and `time` are left alone. */
export function readCar(out: CarState, player: PlayerState, lateral: number, bodyYawRate: number, track: Pick<Track, 'curvature' | 'progress'>): void {
  const { s, x, speed } = player;
  out.s = s;
  out.x = x;
  out.yaw = player.yaw;
  out.speed = speed;
  out.lateral = lateral;
  out.yawRate = bodyYawRate + track.curvature(s) * speed * track.progress(s, x);
  out.steer = player.steer;
  out.throttle = player.throttle;
  out.brake = player.brake;
  out.roll = player.roll;
  out.pitch = player.pitch;
  out.bob = player.bob;
  out.gear = player.gear;
  out.handbrake = player.handbrake;
  out.reversing = player.reversing ?? false;
  out.damage = player.damage;
  for (let i = 0; i < 4; i++) out.slip[i] = player.wheels[i]!.slip;
  for (let i = 0; i < 6; i++) out.hits[i] = player.hits?.[i] ?? 0;
}
