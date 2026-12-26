import { ROAD } from '../core/config';
import type { Body } from './contact';
import { neutral, type Controls } from './controls';
import { TUNING } from './tuning';

const LANES = ROAD.lanes;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface PilotStyle {
  /** Speed to hold on a free road, m/s. */
  pace: number;
  /** Extra room wanted when changing lanes and following; 1 is normal, less is daring. */
  caution: number;
}

/** Drives a hero-class car through traffic with the same controls a player has. */
export class Pilot {
  readonly controls: Controls = neutral();
  goal = 1;
  /** Steps left of dropping back to get out from behind someone. */
  private backing = 0;

  constructor(public style: PilotStyle) {}

  reset(x: number): void {
    this.goal = nearestLane(x);
    this.backing = 0;
    Object.assign(this.controls, neutral());
  }

  drive(self: Body, others: readonly Body[]): Controls {
    const { pace, caution } = this.style;
    const here = nearestLane(self.x);
    // Wrecks lie across lanes, so a lane counts as taken by whatever reaches into it.
    const view = LANES.map((x, lane) => {
      let gap = 260;
      let speed = pace;
      let shut = false;
      let beside = Infinity;
      for (const o of others) {
        if (o === self) continue;
        const wide = Math.abs(Math.cos(o.yaw)) * o.halfWidth + Math.abs(Math.sin(o.yaw)) * o.halfLength;
        const long = Math.abs(Math.cos(o.yaw)) * o.halfLength + Math.abs(Math.sin(o.yaw)) * o.halfWidth;
        if (Math.abs(o.x + o.vx * 0.5 - x) > wide + self.halfWidth + 0.3) continue;
        const ds = o.s - self.s;
        const free = Math.abs(ds) - long - self.halfLength;
        if (ds > 0 && free < gap) {
          gap = Math.max(0, free);
          speed = o.speed;
        }
        const closing = ds > 0 ? self.speed - o.speed : o.speed - self.speed;
        if (lane !== here && free < 2 * caution + Math.max(0, closing) * 0.75 * caution) {
          shut = true;
          beside = Math.min(beside, o.speed);
        }
      }
      return { gap, speed, shut, beside };
    });

    const value = (lane: number) => {
      const { gap, speed } = view[lane]!;
      return Math.min(200, gap) + clamp(speed - self.speed, -30, 5) * 1.5;
    };
    const reachable = (lane: number) =>
      lane === here || (!view[lane]!.shut && (Math.abs(lane - here) < 2 || (!view[1]!.shut && view[1]!.gap > 6 * caution + Math.max(0, self.speed - view[1]!.speed) * 1.3)));
    if (this.goal !== here && !reachable(this.goal)) this.goal = here;
    let best = value(this.goal) + 25;
    for (let lane = 0; lane < LANES.length; lane++) {
      if (lane === this.goal || !reachable(lane) || value(lane) <= best) continue;
      best = value(lane);
      this.goal = lane;
    }

    // What is really in front of the nose, also halfway between two lanes.
    const lead = { gap: 260, speed: pace };
    for (const o of others) {
      const free = o.s - self.s - o.halfLength - self.halfLength;
      if (o === self || o.s < self.s || free > lead.gap || Math.abs(o.x + o.vx * 0.3 - self.x - self.vx * 0.3) > o.halfWidth + self.halfWidth + 0.2) continue;
      lead.gap = Math.max(0, free);
      lead.speed = o.speed;
    }
    const next = view[this.goal]!;
    // Fastest speed from which it can still settle behind the car ahead.
    const safe = (v: { gap: number; speed: number }) => Math.sqrt(Math.max(0, v.speed) ** 2 + 2 * 8 * Math.max(0, v.gap - 4 * caution));
    let wanted = Math.min(pace, safe(next), safe(lead));
    if (this.goal !== here) this.backing = 0;
    else if (this.backing === 0 && lead.gap < 40 && lead.speed < pace - 6) {
      // Boxed in: some lane is better, but a car alongside is in the way. Drop back behind it and go round.
      const better = view.some((v, lane) => lane !== here && Math.min(200, v.gap) > lead.gap + 30) || (view[here - 1]?.shut ?? view[here + 1]!.shut);
      if (better) this.backing = 260;
    }
    if (this.backing > 0) {
      this.backing--;
      for (const side of [view[here - 1], view[here + 1]]) {
        const neighbour = !side ? Infinity : Math.min(side.beside, side.gap < 25 ? side.speed : Infinity);
        if (neighbour < pace) wanted = Math.min(wanted, neighbour - 5);
      }
    }

    const c = this.controls;
    const off = LANES[this.goal]! - self.x;
    // Sideways speed from which it can still stop in the lane.
    c.steer = (Math.sign(off) * Math.min(9, Math.abs(off) * 2.4, Math.sqrt(9 * Math.abs(off)))) / TUNING.laneSpeed;
    c.throttle = clamp((wanted - self.speed) * 0.4 + 0.3, 0, 1);
    c.brake = clamp((self.speed - wanted - 1) * 0.3, 0, 1);
    return c;
  }
}

export function nearestLane(x: number): number {
  return LANES.reduce((near, lane, i) => (Math.abs(lane - x) < Math.abs(LANES[near]! - x) ? i : near), 0);
}
