import type { Relative, Track } from '../core/track';
import type { Body } from './contact';

/** Something a camera must not end up in. */
export interface Obstacle {
  readonly body: Body;
  readonly height: number;
}

/** Metres kept from other cars, and from the own one where they leave no room for that. */
const KEPT = 0.5;
const OWN = 0.35;
/** The camera comes this many metres closer for each radian that it turns or sinks towards something: gently, instead of a jump. */
const GIVE = 9;
/** Directions looked at. They are fixed on the road, not to the camera, or the result would jump from one to the next. */
const RAYS = 180;
/** Metres over the roof when it has to go above a car that touches the own one. */
const OVER = 0.4;

const SEEN: Relative = { ahead: 0, right: 0, turn: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Point = readonly [right: number, along: number];

/** Outline of a car on the road around another one, grown by `more` metres. */
function outline(track: Track, me: Body, { yaw, halfLength, halfWidth, s, x }: Body, more: number): Point[] {
  const { ahead, right, turn } = track.relative(me, { s, x }, SEEN);
  const [sin, cos] = [Math.sin(yaw - turn), Math.cos(yaw - turn)];
  const [l, w] = [halfLength + more, halfWidth + more];
  return ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([r, f]) => [right + r * w * cos - f * l * sin, ahead + r * w * sin + f * l * cos]);
}

/** Metres from the middle of the own car to an outline in a direction, or Infinity. Inside it, the far side counts only with `out`. */
function reach(corners: readonly Point[], dirX: number, dirS: number, out = false): number {
  let first = Infinity;
  let hits = 0;
  corners.forEach(([ax, as], i) => {
    const [bx, bs] = corners[(i + 1) % 4]!;
    const [ex, es] = [bx - ax, bs - as];
    const det = dirX * es - dirS * ex;
    if (Math.abs(det) < 1e-9) return;
    const d = (ax * es - as * ex) / det;
    const t = (ax * dirS - as * dirX) / det;
    if (d < 0 || t < 0 || t > 1) return;
    hits++;
    first = Math.min(first, d);
  });
  return hits === 1 && !out ? 0 : first;
}

/**
 * How far a camera on an arm around `me` can go without entering another car. `turn` is its direction, 0 behind the car
 * along the road; `slope` the rise of the arm per metre, from `aim` metres above the road. Where the others leave no
 * room, `rise` lifts it over them. Everything changes gradually with the direction.
 */
export function armRoom(track: Track, me: Body, others: readonly Obstacle[], turn: number, slope: number, aim: number, wanted: number): { arm: number; rise: number } {
  const own = reach(outline(track, me, me, OWN), Math.sin(turn), -Math.cos(turn), true);
  const above = Math.atan((slope * wanted) / Math.max(own, wanted));
  // Along the arm, not over the ground: a steep arm rises a lot for every metre outwards.
  const give = GIVE * Math.cos(above);
  let arm = wanted;
  let rise = 0;
  for (const { body, height } of others) {
    if (body === me) continue;
    const corners = outline(track, me, body, KEPT);
    if (Math.min(...corners.map(([r, a]) => Math.hypot(r, a))) > wanted + body.halfLength) continue;
    let limit = Infinity;
    for (let i = 0; i < RAYS; i++) {
      const at = (2 * Math.PI * i) / RAYS;
      const d = reach(corners, Math.sin(at), -Math.cos(at));
      if (d === Infinity) continue;
      const away = Math.abs(Math.atan2(Math.sin(at - turn), Math.cos(at - turn)));
      // Over the roof there is nothing in the way.
      const over = above - Math.atan((height + KEPT - aim) / Math.max(0.5, d));
      limit = Math.min(limit, d + give * (away + Math.max(0, over)));
    }
    arm = Math.min(arm, limit);
    // Begins while there is still more than a metre of room, so that it does not leap up at a lorry.
    const short = clamp((own - limit + 1.4) / 1.6, 0, 1);
    rise = Math.max(rise, short * (height + OVER - aim - Math.min(own, wanted) * slope));
  }
  // Never further out than asked for: from high above, the arm may well end over the own roof.
  return { arm: Math.max(Math.min(own, wanted), arm), rise };
}
