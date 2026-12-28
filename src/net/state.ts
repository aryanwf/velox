/**
 * The state of one car on the wire, 34 bytes: enough to draw it. A browser sends it to the room, which passes it on
 * with the sender's slot as one more byte. Nothing here allocates.
 */
import type { CarState } from '../core/carState';

export { carState, copyState, readCar, type CarState } from '../core/carState';

export const STATE_VERSION = 1;
export const STATE_BYTES = 34;
export const RELAY_BYTES = STATE_BYTES + 1;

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
