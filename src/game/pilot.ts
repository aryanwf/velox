import { ROAD, SIM_DT } from '../core/config';
import { Rng } from '../core/rng';
import type { Body } from './contact';
import { neutral, type Controls } from './controls';
import { TUNING } from './tuning';

const LANES = ROAD.lanes;
/** The plan looks this many steps of this many seconds ahead. */
const STEPS = 20;
const STEP = 0.3;
/** Steps a lane change takes; both lanes have to be free for that long. */
const CHANGE = 4;
/** Steps that must be free to keep a speed. */
const SOON = 13;
/** Simulation steps between two plans. */
const REPLAN = 14;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface PilotStyle {
  /** Speed to hold on a free road, m/s. */
  pace: number;
  /** Extra room wanted around other cars; 1 is normal, less is daring. */
  caution: number;
  /** Uses the boost on free stretches. */
  boosts?: boolean;
  /** Lapses of attention per minute: for up to a second and a half it drives on without looking. */
  slips?: number;
  seed?: number;
}

/** Something on the road. Traffic also shows where it is about to go. */
type Obstacle = Body & { readonly indicator?: -1 | 0 | 1 };

interface Plan {
  /** Lane to be in, or to move to now. */
  goal: number;
  /** Steps without a collision. */
  clear: number;
}

/**
 * Drives a hero-class car through traffic with the same controls a player has. It plans a few seconds ahead: for several
 * speeds it looks for a sequence of lanes that stays free, and takes the fastest one that works.
 */
export class Pilot {
  readonly controls: Controls = neutral();
  goal = 1;
  private speed = 0;
  private clear = STEPS;
  private wait = 0;
  private rng = new Rng(1);
  /** Bit per lane and step: taken by someone else. */
  private readonly taken = new Uint8Array(STEPS + CHANGE + 1);

  constructor(public style: PilotStyle) {}

  reset(x: number): void {
    this.goal = nearestLane(x);
    this.wait = 0;
    this.rng = new Rng(this.style.seed ?? 1).fork('pilot');
    this.speed = this.style.pace;
    Object.assign(this.controls, neutral());
  }

  drive(self: Body, others: readonly Obstacle[]): Controls {
    const { pace, boosts } = this.style;
    if (this.wait-- <= 0) {
      this.wait = REPLAN;
      if (this.rng.chance(((this.style.slips ?? 0) * REPLAN * SIM_DT) / 60)) this.wait = Math.round(this.rng.range(70, 180));
      this.decide(self, others);
    }

    let wanted = Math.min(this.speed, pace);
    // Last resort: something is right in front and the plan did not see it coming.
    for (const o of others) {
      const gap = o.s - self.s - o.halfLength - self.halfLength;
      if (o === self || o.s < self.s || gap > 90) continue;
      if (Math.abs(o.x + o.vx * 0.3 - self.x - self.vx * 0.3) > o.halfWidth + self.halfWidth + 0.15) continue;
      const closing = self.speed - o.speed;
      if (closing > 0 && (closing * closing) / (2 * Math.max(0.5, gap - 2)) > 7) wanted = Math.min(wanted, o.speed - 2);
      else if (gap < 5) wanted = Math.min(wanted, o.speed);
    }

    const c = this.controls;
    const off = LANES[this.goal]! - self.x;
    // Sideways speed from which it can still stop in the lane.
    c.steer = (Math.sign(off) * Math.min(9, Math.abs(off) * 2.4, Math.sqrt(9 * Math.abs(off)))) / TUNING.laneSpeed;
    c.throttle = clamp((wanted - self.speed) * 0.4 + 0.5, 0, 1);
    c.brake = clamp((self.speed - wanted - 1) * 0.3, 0, 1);
    c.boost = boosts === true && this.clear >= STEPS && Math.abs(off) < 1 && wanted >= pace && self.speed > 25;
    return c;
  }

  private decide(self: Body, others: readonly Obstacle[]): void {
    const { pace } = this.style;
    let best: Plan | null = null;
    let bestSpeed = 0;
    let bestScore = -Infinity;
    for (const speed of [pace, pace * 0.9, pace * 0.8, pace * 0.7, pace * 0.6, 30, 22, 14]) {
      if (speed > pace) continue;
      const plan = this.plan(self, others, speed);
      // Four free seconds are enough to go on: the road ahead changes by then. Below that, whatever gains time.
      const score = plan.clear >= SOON ? 500 + speed * (0.6 + (0.4 * plan.clear) / STEPS) - (plan.clear < STEPS ? 12 : 0) : plan.clear * 10 - speed * 0.4;
      if (score > bestScore) {
        best = plan;
        bestSpeed = speed;
        bestScore = score;
      }
      if (plan.clear >= STEPS) break;
    }
    this.goal = best!.goal;
    this.clear = best!.clear;
    this.speed = bestSpeed;
  }

  /** Fewest lane changes that keep the car clear for the longest time at a given speed. */
  private plan(self: Body, others: readonly Obstacle[], speed: number): Plan {
    this.predict(self, others, speed);
    const { taken } = this;
    const here = nearestLane(self.x);
    const free = (step: number, lane: number) => (taken[Math.min(step, STEPS)]! & (1 << lane)) === 0;
    /** Cost to be settled in a lane at a step, and the first lane the way there went to. */
    const cost = Array.from({ length: STEPS + CHANGE + 1 }, () => [Infinity, Infinity, Infinity]);
    const first = Array.from({ length: STEPS + CHANGE + 1 }, () => [here, here, here]);
    const moving = this.goal !== here || Math.abs(self.x - LANES[here]!) > 0.8;
    if (moving) {
      // Halfway between two lanes: finishing the change or going back both take a moment.
      const toGoal = clamp(Math.ceil((Math.abs(self.x - LANES[this.goal]!) / ROAD.laneWidth) * CHANGE), 1, CHANGE);
      cost[toGoal]![this.goal] = 0;
      first[toGoal]![this.goal] = this.goal;
      if (here !== this.goal) {
        cost[1]![here] = 0.7;
        first[1]![here] = here;
      }
    } else cost[0]![here] = 0;

    let clear = 0;
    let goal = here;
    let least = Infinity;
    for (let step = 0; step <= STEPS; step++) {
      for (let lane = 0; lane < LANES.length; lane++) {
        const paid = cost[step]![lane]!;
        if (paid === Infinity || !free(step, lane)) continue;
        if (step > clear || (step === clear && paid < least)) {
          clear = step;
          least = paid;
          goal = first[step]![lane]!;
        }
        const reach = (to: number, at: number, price: number) => {
          if (at > STEPS + CHANGE || price >= cost[at]![to]!) return;
          cost[at]![to] = price;
          first[at]![to] = step === 0 && !moving ? to : first[step]![lane]!;
        };
        reach(lane, step + 1, paid);
        for (const to of [lane - 1, lane + 1]) {
          if (to < 0 || to >= LANES.length) continue;
          let open = true;
          for (let k = 0; k <= CHANGE && open; k++) open = free(step + k, to) && (k > CHANGE - 2 || free(step + k, lane));
          // Later changes cost a little less, so that it does not swerve before it has to.
          if (open) reach(to, step + CHANGE, paid + 1 - step * 0.004);
        }
      }
    }
    return { goal, clear };
  }

  private predict(self: Body, others: readonly Obstacle[], speed: number): void {
    const { taken } = this;
    const { caution } = this.style;
    taken.fill(0);
    let s = self.s;
    let v = self.speed;
    for (let step = 0; step <= STEPS; step++) {
      const time = step * STEP;
      for (const o of others) {
        if (o === self) continue;
        const sin = Math.abs(Math.sin(o.yaw));
        const cos = Math.abs(Math.cos(o.yaw));
        const long = cos * o.halfLength + sin * o.halfWidth + self.halfLength;
        const wide = cos * o.halfWidth + sin * o.halfLength + self.halfWidth;
        // Room grows with the time ahead, because the guess gets worse.
        const room = (1.2 + 0.35 * time) * caution + Math.abs(v - o.speed) * 0.06;
        if (Math.abs(o.s + o.speed * time - s) > long + room) continue;
        const x = o.x + o.vx * Math.min(time, 0.8);
        const drift = (o.indicator ?? 0) * ROAD.laneWidth;
        for (let lane = 0; lane < LANES.length; lane++) {
          if (Math.abs(x - LANES[lane]!) < wide + 0.25 || (drift !== 0 && Math.abs(o.x + drift - LANES[lane]!) < wide)) taken[step]! |= 1 << lane;
        }
      }
      v += clamp(speed - v, -8 * STEP, 4.5 * STEP);
      s += v * STEP;
    }
  }
}

export function nearestLane(x: number): number {
  return LANES.reduce((near, lane, i) => (Math.abs(lane - x) < Math.abs(LANES[near]! - x) ? i : near), 0);
}
