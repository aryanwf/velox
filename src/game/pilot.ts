import { SIM_DT } from '../core/config';
import type { RacingLine } from '../core/racingLine';
import { Rng } from '../core/rng';
import type { Body } from './contact';
import { neutral, type Controls } from './controls';
import { laneWidth, nearestLane, type Lanes } from './lanes';


/** The plan looks this many steps of this many seconds ahead. */
const STEPS = 20;
const STEP = 0.3;
/** Steps a lane change takes on asphalt, and at most; both lanes have to be free for that long. */
const CHANGE = 4;
const SLOWEST_CHANGE = 9;
/** Steps that must be free to keep a speed. */
const SOON = 13;
/** On snow: seconds of its own sideways movement it allows for, and the share of an error it corrects at once. */
const SNOW_LEAD = 0.4;
const SNOW_CORRECTION = 0.3;
/** Simulation steps between two plans. */
const REPLAN = 10;
/** Metres between the quick line and the lines beside it. */
const BESIDE = 2.9;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface PilotStyle {
  /** Speed to hold on a free road, m/s. */
  pace: number;
  /** Extra room wanted around other cars; 1 is normal, less is daring. */
  caution: number;
  /** Share of the tyres' grip used in bends and for braking. */
  skill: number;
  /** Lapses of attention per minute: for up to a second and a half it drives on without looking, and brakes late. */
  slips?: number;
  seed?: number;
}

/** What a pilot knows about the road. */
export interface Route {
  readonly lanes: Lanes;
  /** Fastest speed for a sideways acceleration in the middle of the road, all bends ahead included. */
  speed(s: number, grip: number): number;
  /** The quick line for this driver's car and courage. Racers follow it when nobody is near. */
  readonly line?: RacingLine;
  /** The lanes are the quick line and the room on both sides of it, so it is followed in company too. */
  readonly closed?: boolean;
}

/** On a road closed to traffic a racer thinks in the quick line and one car's width to either side. */
export function linesBeside(line: RacingLine, clearance: number): Lanes {
  const beside = [0, 0, 0];
  return (s) => {
    const at = line.offset(s);
    beside[0] = Math.max(line.track.edge(s, -1) + clearance, at - BESIDE);
    beside[1] = at;
    beside[2] = Math.min(line.track.edge(s, 1) - clearance, at + BESIDE);
    return beside;
  };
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
  /** Sideways acceleration the road allows, m/s²: on snow everything has to happen more gently. */
  grip = 11.5;
  private speed = 0;
  private wait = 0;
  /** Steps a lane change takes with this grip. */
  private change = CHANGE;
  private rng = new Rng(1);
  /** Seconds left of not paying attention. */
  private dreaming = 0;
  private pace = 0;
  /** Bit per lane and step: taken by someone else. */
  private readonly taken = new Uint8Array(STEPS + SLOWEST_CHANGE + 1);

  constructor(
    public style: PilotStyle,
    private readonly route: Route,
  ) {}

  private lanesAt(s: number): readonly number[] {
    return this.route.lanes(s);
  }

  reset(s: number, x: number): void {
    this.goal = nearestLane(this.lanesAt(s), x);
    this.wait = this.dreaming = 0;
    this.rng = new Rng(this.style.seed ?? 1).fork('pilot');
    this.speed = this.style.pace;
    Object.assign(this.controls, neutral());
  }

  drive(self: Body, others: readonly Obstacle[]): Controls {
    const { style, route } = this;
    const lanes = this.lanesAt(self.s);
    this.change = Math.min(SLOWEST_CHANGE, Math.round(CHANGE / Math.sqrt(this.grip / 11.5)));
    // How hard it can brake, with a little kept for steering.
    const stop = Math.min(7, this.grip * 0.7);
    this.goal = Math.min(this.goal, lanes.length - 1);
    this.dreaming = Math.max(0, this.dreaming - SIM_DT);
    const { line } = route;
    // Alone on the road, a racer takes the quick line; in company it thinks in lanes.
    const nobody = line !== undefined && !others.some((o) => o !== self && o.s - self.s > -9 && o.s - self.s < Math.max(24, self.speed * 1.1));
    const alone = nobody && !route.closed;
    if (nobody && route.closed) this.goal = 1;
    const onLine = alone || (route.closed === true && this.goal === 1);
    const slack = this.dreaming > 0 ? 1.1 : 1;
    const limit = onLine ? line!.speed(self.s) : route.closed ? line!.speed(self.s) * 0.92 : route.speed(self.s, this.grip * style.skill);
    const pace = (this.pace = Math.min(style.pace, slack * limit));
    if (this.wait-- <= 0) {
      this.wait = REPLAN;
      if (this.rng.chance(((style.slips ?? 0) * REPLAN * SIM_DT) / 60)) this.dreaming = this.rng.range(0.6, 1.5);
      if (this.dreaming === 0) this.decide(self, others);
    }

    let wanted = Math.min(this.speed, pace);
    // Running wide in or after a bend: wait with the throttle until the car is back on its line.
    if (route.closed && Math.abs(line!.curvature(self.s - 8)) > 0.004) {
      const wide = (this.goalAt(self.s) - self.x) * Math.sign(line!.curvature(self.s - 8));
      wanted *= 1 - clamp((wide - 0.4) * 0.09, 0, 0.2);
    }
    // Last resort: something is right in front and the plan did not see it coming.
    for (const o of others) {
      const gap = o.s - self.s - o.halfLength - self.halfLength;
      if (o === self || o.s < self.s || gap > (stop < 7 ? 160 : 90)) continue;
      if (Math.abs(o.x + o.vx * 0.3 - self.x - self.vx * 0.3) > o.halfWidth + self.halfWidth + 0.15) continue;
      const closing = self.speed - o.speed;
      if (closing > 0 && (closing * closing) / (2 * Math.max(0.5, gap - 2)) > stop) wanted = Math.min(wanted, o.speed - 2);
      else if (gap < 5) wanted = Math.min(wanted, o.speed);
    }

    const c = this.controls;
    const ahead = self.s + self.speed * (route.closed ? 0.2 : 0.12);
    // On snow a car answers late: it looks further ahead and corrects gently, or it swings wider with every correction.
    const calm = clamp((9.5 - this.grip) / 4, 0, 1);
    const off = (alone ? line!.offset(ahead) : this.goalAt(ahead)) - self.x - self.vx * calm * SNOW_LEAD;
    // Sideways speed from which it can still stop in the lane.
    const sure = Math.sqrt(this.grip / 11.5);
    c.across = Math.sign(off) * Math.min((route.closed ? 3 : 6) * sure, Math.abs(off) * (route.closed ? 1.4 : 1.7) * sure * sure, Math.sqrt(0.5 * this.grip * sure * Math.abs(off)));
    c.curve = 0;
    if (line && (alone || route.closed)) {
      // Along the line: its own movement across the road, and its own bend.
      c.across += ((line.offset(ahead + 4) - line.offset(ahead - 4)) / 8) * self.speed;
      c.curve = line.curvature(ahead) - line.track.curvature(ahead);
      if (alone) this.goal = nearestLane(lanes, self.x);
    }
    if (calm > 0) c.across = self.vx + (c.across - self.vx) * (1 - calm * (1 - SNOW_CORRECTION));
    c.throttle = clamp((wanted - self.speed) * 0.4 + 0.5, 0, 1);
    c.brake = clamp((self.speed - wanted - 1) * 0.3, 0, 1);
    return c;
  }

  /** Where the lane it is heading for lies at `s`. The plan may count on one that opens further on, or that ends before there. */
  private goalAt(s: number): number {
    const lanes = this.lanesAt(s);
    return lanes[Math.min(this.goal, lanes.length - 1)]!;
  }

  private decide(self: Body, others: readonly Obstacle[]): void {
    const { pace } = this;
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
    this.speed = bestSpeed;
  }

  /** Fewest lane changes that keep the car clear for the longest time at a given speed. */
  private plan(self: Body, others: readonly Obstacle[], speed: number): Plan {
    const lanes = this.lanesAt(self.s + 20);
    // The lane it is heading for may end before there.
    this.goal = Math.min(this.goal, lanes.length - 1);
    this.predict(self, others, speed);
    const { taken } = this;
    const here = nearestLane(lanes, self.x);
    const free = (step: number, lane: number) => (taken[Math.min(step, STEPS)]! & (1 << lane)) === 0;
    /** Cost to be settled in a lane at a step, and the first lane the way there went to. */
    const cost = Array.from({ length: STEPS + this.change + 1 }, () => lanes.map(() => Infinity));
    const first = Array.from({ length: STEPS + this.change + 1 }, () => lanes.map(() => here));
    const moving = this.goal !== here || Math.abs(self.x - lanes[here]!) > 0.8;
    if (moving) {
      // Halfway between two lanes: finishing the change or going back both take a moment.
      const toGoal = clamp(Math.ceil((Math.abs(self.x - lanes[this.goal]!) / laneWidth(lanes)) * this.change), 1, this.change);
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
      for (let lane = 0; lane < lanes.length; lane++) {
        const paid = cost[step]![lane]!;
        if (paid === Infinity || !free(step, lane)) continue;
        if (step > clear || (step === clear && paid < least)) {
          clear = step;
          least = paid;
          goal = first[step]![lane]!;
        }
        const reach = (to: number, at: number, price: number) => {
          if (at > STEPS + this.change || price >= cost[at]![to]!) return;
          cost[at]![to] = price;
          first[at]![to] = step === 0 && !moving ? to : first[step]![lane]!;
        };
        reach(lane, step + 1, paid);
        for (const to of [lane - 1, lane + 1]) {
          if (to < 0 || to >= lanes.length) continue;
          let open = true;
          for (let k = 0; k <= this.change && open; k++) open = free(step + k, to) && (k > this.change - 2 || free(step + k, lane));
          // Later changes cost a little less, so that it does not swerve before it has to.
          if (open) reach(to, step + this.change, paid + 1 - step * 0.004);
        }
      }
    }
    return { goal, clear };
  }

  private predict(self: Body, others: readonly Obstacle[], speed: number): void {
    const { taken } = this;
    const { caution } = this.style;
    const lanes = this.lanesAt(self.s + 20);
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
        const drift = (o.indicator ?? 0) * laneWidth(lanes);
        for (let lane = 0; lane < lanes.length; lane++) {
          if (Math.abs(x - lanes[lane]!) < wide + 0.25 || (drift !== 0 && Math.abs(o.x + drift - lanes[lane]!) < wide)) taken[step]! |= 1 << lane;
        }
      }
      v += clamp(speed - v, -Math.min(8, this.grip * 0.8) * STEP, Math.min(4.5, this.grip * 0.45) * STEP);
      s += v * STEP;
    }
  }
}
