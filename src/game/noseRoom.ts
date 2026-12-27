import type { Relative, Track } from '../core/track';
import type { Body } from './contact';

/** Metres the camera at the bumper keeps from whatever is ahead: more than its near plane, and enough to see it as a car. */
const KEPT = 0.35;
/** The furthest it goes back, metres. Bodies that hit each other hard overlap by up to 0.2 for a moment. */
const MOST = 0.75;
/** Half the width that is looked at. Towards the edges things count less, so that a car that cuts in moves the camera gently. */
const HALF = 0.95;
const RAYS = 39;

const SEEN: Relative = { ahead: 0, right: 0, turn: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Outline of a body as seen from the car: to its right, and forwards. */
function outline(track: Track, me: Body, other: Body): [right: number, forward: number][] {
  const { ahead, right, turn } = track.relative(me, other, SEEN);
  const [sin, cos] = [Math.sin(me.yaw), Math.cos(me.yaw)];
  const yaw = other.yaw - turn;
  const [otherSin, otherCos] = [Math.sin(yaw), Math.cos(yaw)];
  return ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([r, f]) => {
    const ds = ahead + r * other.halfWidth * otherSin + f * other.halfLength * otherCos;
    const dx = right + r * other.halfWidth * otherCos - f * other.halfLength * otherSin;
    return [ds * sin + dx * cos, ds * cos - dx * sin];
  });
}

/**
 * How far a camera `eye` metres in front of the middle of the car has to go back so that it does not end up inside the
 * car ahead or in the wall. It depends on the places alone, and changes no faster than they do.
 */
export function roomAtNose(track: Track, me: Body, others: readonly Body[], eye: number): number {
  const near = others
    .filter((o) => o !== me && Math.abs(o.s - me.s) < 2 * (o.halfLength + me.halfLength) + 4)
    .map((o) => outline(track, me, o))
    .filter((corners) => Math.max(...corners.map(([, f]) => f)) > me.halfLength);
  const [sin, cos] = [Math.sin(me.yaw), Math.cos(me.yaw)];
  // The barrier on the side the nose points to.
  const side = sin > 0 ? -1 : 1;
  const wall = track.edge(me.s, side) + side * track.runoff;
  let back = 0;
  for (let i = 0; i < RAYS; i++) {
    const u = HALF * ((2 * i) / (RAYS - 1) - 1);
    let first = Math.abs(sin) > 0.02 ? (me.x + u * cos - wall) / sin : Infinity;
    if (first < 0) first = Infinity;
    for (const corners of near) {
      corners.forEach(([q, f], k) => {
        const [toQ, toF] = corners[(k + 1) % 4]!;
        if ((q <= u) === (toQ <= u)) return;
        first = Math.min(first, f + ((toF - f) * (u - q)) / (toQ - q));
      });
    }
    back = Math.max(back, clamp(KEPT - (first - eye), 0, MOST) * smooth(1 - Math.abs(u) / HALF));
  }
  return back;
}
