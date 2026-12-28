import type { Relative, Track } from '../core/track';
import type { Obstacle } from './armRoom';
import type { Body } from './contact';

/** Metres kept to a lorry or bus, and the least that is left of the arm: then the camera looks down on the car. */
const KEPT = 0.45;
export const SHORTEST = 2.3;
/** Half the width behind the car that is looked at: up to a lorry in the next lane, which stays just outside. Towards its edges things count less, so nothing comes in with a jump. */
const HALF = 2;
const RAYS = 41;
/** Vehicles count from the moment their roof is this close under the camera, and fully a little later. Cars never do. */
const UNDER = 0.2;
const FULLY = 0.15;
/** How fast it comes closer and goes back, per second. Slowly back, or it would pump while somebody follows at a changing distance. */
const IN = 5;
const OUT = 0.7;
/** Metres it may lag behind: less than is kept free. */
const LATE = 0.25;

const SEEN: Relative = { ahead: 0, right: 0, turn: 0 };
/** The corners of the outline in turn, as right and forward. Their places seen along the arm are written beside it. */
const CORNERS = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const;
const ASIDE = new Float64Array(4);
const OUTWARDS = new Float64Array(4);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Metres by which the arm of the camera that follows a car has to be shorter, so that no lorry or bus stands in it.
 * `turn` is the direction of the arm, 0 behind the car along the road; `height` that of the camera.
 */
export function tooLong(track: Track, me: Body, others: readonly Obstacle[], turn: number, arm: number, height: number): number {
  const dirX = Math.sin(turn);
  const dirS = -Math.cos(turn);
  let cut = 0;
  for (const { body, height: roof } of others) {
    const counts = clamp((roof + UNDER - height) / FULLY, 0, 1);
    if (body === me || counts === 0 || Math.abs(body.s - me.s) > 2 * (arm + body.halfLength) + 6) continue;
    const { ahead, right, turn: bend } = track.relative(me, body, SEEN);
    const sin = Math.sin(body.yaw - bend);
    const cos = Math.cos(body.yaw - bend);
    const { halfLength: l, halfWidth: w } = body;
    // Outline as seen along the arm: aside, and outwards.
    for (let k = 0; k < 4; k++) {
      const [r, f] = CORNERS[k]!;
      const x = right + r * w * cos - f * l * sin;
      const s = ahead + r * w * sin + f * l * cos;
      ASIDE[k] = -x * dirS + s * dirX;
      OUTWARDS[k] = x * dirX + s * dirS;
    }
    for (let i = 1; i < RAYS - 1; i++) {
      const u = HALF * ((2 * i) / (RAYS - 1) - 1);
      let first = Infinity;
      let last = -Infinity;
      for (let k = 0; k < 4; k++) {
        const q = ASIDE[k]!;
        const toQ = ASIDE[(k + 1) % 4]!;
        if ((q <= u) === (toQ <= u)) continue;
        const out = OUTWARDS[k]!;
        const at = out + ((OUTWARDS[(k + 1) % 4]! - out) * (u - q)) / (toQ - q);
        first = Math.min(first, at);
        last = Math.max(last, at);
      }
      // Beside or in front of the car it does not stand in the arm.
      if (last <= 0 || first >= arm + KEPT) continue;
      cut = Math.max(cut, (arm + KEPT - Math.max(0, first)) * counts * smooth(1 - Math.abs(u) / HALF));
    }
  }
  return clamp(cut, 0, Math.max(0, arm - SHORTEST));
}

/** Follows `tooLong` calmly. */
export class FollowingRoom {
  private cut = 0;

  /** Every frame. Returns how much shorter the arm is. */
  update(dt: number, wanted: number): number {
    const rate = wanted > this.cut ? IN : OUT;
    this.cut += (wanted - this.cut) * (1 - Math.exp(-rate * Math.min(dt, 1)));
    // Never so late that it ends up inside after all.
    this.cut = Math.max(this.cut, wanted - LATE);
    if (this.cut < 0.002 && wanted === 0) this.cut = 0;
    return this.cut;
  }

  reset(): void {
    this.cut = 0;
  }
}
