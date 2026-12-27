/**
 * The state of one car on the wire, 34 bytes: enough to draw it. A browser sends it to the room, which passes it on
 * with the sender's slot as one more byte. Nothing here allocates.
 */
import type { Track } from '../core/track';
import type { PlayerState } from '../core/types';

export const STATE_VERSION = 1;
export const STATE_BYTES = 34;
export const RELAY_BYTES = STATE_BYTES + 1;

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

const bytes = new Uint8Array(RELAY_BYTES);
const view = new DataView(bytes.buffer);
const TURN = 2 * Math.PI;
const YAW = 32767 / Math.PI;

/** Rounded and kept within the field; anything that is not a number is 0. */
function fix(value: number, scale: number, least: number, most: number): number {
  const n = Math.round(value * scale);
  return n >= least ? Math.min(n, most) : n < least ? least : 0;
}
const i8 = (v: number, scale: number) => fix(v, scale, -127, 127);
const u8 = (v: number, scale: number) => fix(v, scale, 0, 255);
const i16 = (v: number, scale: number) => fix(v, scale, -32767, 32767);
const nibble = (v: number) => fix(v, 15, 0, 15);

export function encodeState(state: CarState, out: Uint8Array): void {
  view.setUint8(0, STATE_VERSION);
  view.setUint8(1, (state.handbrake ? 1 : 0) | (state.reversing ? 2 : 0) | (fix(state.gear + 1, 1, 0, 15) << 4));
  view.setUint16(2, state.seq & 0xffff);
  view.setUint32(4, fix(state.time, 1, 0, 0xffffffff));
  view.setInt32(8, fix(state.s, 1000, -0x7fffffff, 0x7fffffff));
  view.setInt16(12, i16(state.x, 100));
  view.setInt16(14, i16(state.yaw - TURN * Math.round(state.yaw / TURN), YAW));
  view.setInt16(16, i16(state.speed, 100));
  view.setInt16(18, i16(state.lateral, 100));
  view.setInt16(20, i16(state.yawRate, 1000));
  view.setInt8(22, i8(state.steer, 127));
  view.setUint8(23, u8(state.throttle, 255));
  view.setUint8(24, u8(state.brake, 255));
  view.setInt8(25, i8(state.roll, 400));
  view.setInt8(26, i8(state.pitch, 600));
  view.setInt8(27, i8(state.bob, 100));
  view.setUint8(28, nibble(state.slip[0]!) | (nibble(state.slip[1]!) << 4));
  view.setUint8(29, nibble(state.slip[2]!) | (nibble(state.slip[3]!) << 4));
  view.setUint8(30, u8(state.damage, 255));
  for (let i = 0; i < 3; i++) view.setUint8(31 + i, nibble(state.hits[i * 2]!) | (nibble(state.hits[i * 2 + 1]!) << 4));
  for (let i = 0; i < STATE_BYTES; i++) out[i] = bytes[i]!;
}

/** Takes the sent and the relayed form. False, and `out` untouched, for anything else. */
export function decodeState(data: Uint8Array, out: CarState): boolean {
  if ((data.length !== STATE_BYTES && data.length !== RELAY_BYTES) || data[0] !== STATE_VERSION) return false;
  bytes.set(data);
  const flags = view.getUint8(1);
  out.handbrake = (flags & 1) !== 0;
  out.reversing = (flags & 2) !== 0;
  out.gear = (flags >> 4) - 1;
  out.seq = view.getUint16(2);
  out.time = view.getUint32(4);
  out.s = view.getInt32(8) / 1000;
  out.x = view.getInt16(12) / 100;
  out.yaw = view.getInt16(14) / YAW;
  out.speed = view.getInt16(16) / 100;
  out.lateral = view.getInt16(18) / 100;
  out.yawRate = view.getInt16(20) / 1000;
  out.steer = view.getInt8(22) / 127;
  out.throttle = view.getUint8(23) / 255;
  out.brake = view.getUint8(24) / 255;
  out.roll = view.getInt8(25) / 400;
  out.pitch = view.getInt8(26) / 600;
  out.bob = view.getInt8(27) / 100;
  for (let i = 0; i < 4; i++) out.slip[i] = ((view.getUint8(28 + (i >> 1)) >> ((i & 1) * 4)) & 15) / 15;
  out.damage = view.getUint8(30) / 255;
  for (let i = 0; i < 6; i++) out.hits[i] = ((view.getUint8(31 + (i >> 1)) >> ((i & 1) * 4)) & 15) / 15;
  return true;
}
