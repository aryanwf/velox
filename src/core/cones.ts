import type { Cone } from './motorway';

/**
 * Cones that have been knocked over. Nothing is simulated: where one is follows from the record of the hit and the time
 * since, so that it is the same after a rewind and in a replay.
 */

/** Knocks remembered at once. The oldest is forgotten first, and its cone stands again. */
export const KNOCK_SLOTS = 64;
/** Numbers per record: the cone's id + 1 (0 is none), lap, time of the hit, and velocity along, across and up. */
export const KNOCK_FIELDS = 6;

export class ConeKnocks {
  readonly slots = new Float64Array(KNOCK_SLOTS * KNOCK_FIELDS);
  next = 0;
  /** Seconds that the picture is behind the simulation, while a rewind shows the way back. */
  back = 0;

  clear(): void {
    this.slots.fill(0);
    this.next = this.back = 0;
  }

  add(cone: number, lap: number, time: number, vs: number, vx: number, vy: number): void {
    this.set(this.next, cone, lap, time, vs, vx, vy);
    this.next = (this.next + 1) % KNOCK_SLOTS;
  }

  set(slot: number, cone: number, lap: number, time: number, vs: number, vx: number, vy: number): void {
    const { slots } = this;
    const i = slot * KNOCK_FIELDS;
    slots[i] = cone + 1;
    slots[i + 1] = lap;
    slots[i + 2] = time;
    slots[i + 3] = vs;
    slots[i + 4] = vx;
    slots[i + 5] = vy;
  }

  /** Whether a cone is still in its place for a car that is on this lap. */
  standing(cone: number, lap: number): boolean {
    const { slots } = this;
    for (let i = 0; i < slots.length; i += KNOCK_FIELDS) if (slots[i] === cone + 1 && slots[i + 1] === lap) return false;
    return true;
  }
}

/** A number in 0..1 that looks random, from whole numbers. */
export function scatter(a: number, b: number): number {
  let h = Math.imul(a ^ 0x5bd1e995, 0x27d4eb2d) ^ Math.imul(b + 0x165667b1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 0x100000000;
}

/** The guard rail beside the outer shoulder: metres beyond the paved edge, its top, and how far behind it a cone can end up. */
export const RAIL = { out: 0.55, height: 0.75, behind: 2.3 } as const;
/** Half the width of a cone's foot. */
export const CONE_RADIUS = 0.2;

const GRAVITY = 9.81;
/** How fast the air takes a flying cone's speed away along the road and across it, 1/s. */
const DRAG_ALONG = 0.9;
const DRAG_ACROSS = 0.6;
/** Share of its speed that a cone keeps when it lands, and how fast it stops sliding on the road and in snow, m/s². */
const KEPT = 0.7;
const SLIDE = { road: 9, snow: 30 } as const;
const HOP_SECONDS = 0.3;
const SWING_SECONDS = 0.15;

export interface ConePose {
  /** Metres within the lap, across the road, and above the road. */
  s: number;
  x: number;
  y: number;
  /** Radians that it has tumbled forwards, and turned to the left. */
  tip: number;
  turn: number;
  /** False once it lies still. */
  moving: boolean;
}

const restingPose = (): ConePose => ({ s: 0, x: 0, y: 0, tip: 0, turn: 0, moving: false });
export const createConePose = restingPose;

/**
 * Where a knocked cone is, `age` seconds after the hit recorded in `slot`. `edge` is the offset of the paved edge
 * beside it, along which the rail runs.
 */
export function conePose(cone: Cone, edge: number, { slots }: ConeKnocks, slot: number, age: number, out: ConePose): ConePose {
  const i = slot * KNOCK_FIELDS;
  const lap = slots[i + 1]!;
  const vs = slots[i + 3]!;
  const vx = slots[i + 4]!;
  const vy = slots[i + 5]!;
  const air = (2 * vy) / GRAVITY;
  const flown = Math.min(age, air);
  const alongShare = (1 - Math.exp(-DRAG_ALONG * flown)) / DRAG_ALONG;
  let ds = vs * alongShare;
  let dx = (vx * (1 - Math.exp(-DRAG_ACROSS * flown))) / DRAG_ACROSS;

  // After landing it slides to rest, at once much shorter in the snow behind the rail.
  const landS = vs * Math.exp(-DRAG_ALONG * air);
  const landX = vx * Math.exp(-DRAG_ACROSS * air);
  const rail = edge + RAIL.out;
  const reach = (vx * (1 - Math.exp(-DRAG_ACROSS * air))) / DRAG_ACROSS;
  const decel = cone.x + reach > rail ? SLIDE.snow : SLIDE.road;
  const slideFor = (KEPT * Math.hypot(landS, landX)) / decel;
  const slid = Math.min(Math.max(0, age - air), slideFor);
  const slideShare = slideFor > 0 ? KEPT * (slid - (slid * slid) / (2 * slideFor)) : 0;
  ds += landS * slideShare;
  dx += landX * slideShare;

  // When it meets the rail low down it stops there; higher up it clears it.
  const room = rail - CONE_RADIUS - cone.x;
  /** Metres along the road at which it reached the rail. */
  let railed = Infinity;
  if (vx > 0 && dx > room) {
    const q = (room * DRAG_ACROSS) / vx;
    let meets = q < 1 ? -Math.log(1 - q) / DRAG_ACROSS : Infinity;
    if (meets > air) {
      const rest = room - reach;
      const k = landX > 0 ? (2 * rest) / (landX * KEPT * slideFor) : 1;
      meets = air + slideFor * (1 - Math.sqrt(Math.max(0, 1 - k)));
    }
    const height = meets < air ? vy * meets - (GRAVITY / 2) * meets * meets : 0;
    const sliding = Math.min(Math.max(0, meets - air), slideFor);
    railed =
      (vs * (1 - Math.exp(-DRAG_ALONG * Math.min(meets, air)))) / DRAG_ALONG +
      (slideFor > 0 ? landS * KEPT * (sliding - (sliding * sliding) / (2 * slideFor)) : 0);
    if (height < RAIL.height) {
      // Scraping along the rail, it does not get much further.
      ds = Math.min(ds, railed + (ds - railed) * 0.3);
      dx = room;
    } else dx = Math.min(dx, rail + RAIL.behind - cone.x);
  }

  // The board and the vehicle turn it towards the lanes as it comes up to them, and it stays on that side.
  for (let k = 0; k < cone.solid.length; k++) {
    const box = cone.solid[k]!;
    const rear = box.s - box.halfLength;
    // Not those hit beyond them, nor those that are out by the rail before they get there, and so pass outside.
    if (cone.s >= box.s + box.halfLength || railed < rear - cone.s) continue;
    const clear = box.x - box.halfWidth - CONE_RADIUS;
    // Some stand closer beside it than that, and are not to jump when hit.
    const give = Math.max(0, cone.x - clear - Math.max(0, rear - cone.s));
    dx = Math.min(dx, clear + give + Math.max(0, rear - cone.s - ds) - cone.x);
  }

  const end = air + slideFor;
  const done = end > 0 ? Math.min(1, age / end) : 1;
  const eased = 1 - (1 - done) * (1 - done);
  const seed = scatter(cone.id, Math.round(vs * 64) + lap * 7919);
  const hop = slid > 0 && slid < HOP_SECONDS ? Math.min(0.25, vy * 0.04) * Math.sin((Math.PI * slid) / HOP_SECONDS) : 0;
  out.s = cone.s + ds;
  out.x = cone.x + dx;
  out.y = age < air ? Math.max(0, vy * age - (GRAVITY / 2) * age * age) : hop;
  // It comes to rest on its side, after more somersaults the higher it went.
  out.tip = (Math.PI / 2) * (1 + 2 * Math.min(2, Math.floor(vy / 2.5))) * eased;
  // Quickly across the road, so that whoever follows sees it side on and not its foot.
  const swung = 1 - (1 - Math.min(1, age / SWING_SECONDS)) ** 2;
  out.turn = (vx > 0 ? -1 : 1) * (Math.PI / 2 + (seed - 0.5) * 0.9) * swung;
  out.moving = age < end;
  return out;
}
