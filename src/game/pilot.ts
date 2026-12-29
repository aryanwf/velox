import { SIM_DT } from '../core/config';
import type { RacingLine } from '../core/racingLine';
import { Rng } from '../core/rng';
import type { Body } from './contact';
import { neutral, type Controls } from './controls';
import { laneWidth, nearestLane, type Lanes } from './lanes';


/** The plan looks this many steps of this many seconds ahead. */
const STEPS = 20;
const STEP = 0.3;
/** Steps a lane change takes; both lanes have to be free for that long. */
const CHANGE = 4;
/** Steps that must be free to keep a speed. */
const SOON = 13;
/** Simulation steps between two plans. */
const REPLAN = 10;
/** Metres between the quick line and the lines beside it. */
const BESIDE = 2.9;
/** Speeds it can settle for below the pace, m/s. In traffic with too few it swings between braking and pushing and never gets past. */
const SLOW = [30, 22, 14];
const SLOW_IN_TRAFFIC = [34, 30, 26, 22, 18, 14];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** After the start the field is packed: for so many seconds, and as many more fading, everybody leaves more room. */
const PACKED = 12;
const PACKED_ROOM = 0.5;
/** Metres kept to the car in front then, and the braking that is planned for it, m/s². */
const PACKED_GAP = 3;
const PACKED_BRAKES = 3.5;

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

/** Numbers noted about each of the others: s, x, speed, vx, indicator, and the room it takes along and across. */
const FIELDS = 7;

/** Something on the road. Traffic also shows where it is about to go. */
type Obstacle = Body & { readonly indicator?: -1 | 0 | 1; readonly fixed?: boolean };

/**
 * What a plan needs to know about the others, noted once for all the speeds it tries: asking the cars again at every
 * step ahead made a new number each time. Shared by all pilots, who decide one after another.
 */
let noted = new Float64Array(64 * FIELDS);
let notes = 0;
/** The plan's table: the cost of being settled in a lane at a step, and the first lane of the way there. */
let cost = new Float64Array((STEPS + CHANGE + 1) * 6);
let first = new Uint8Array(cost.length);

const free = (taken: Uint8Array, step: number, lane: number) => (taken[Math.min(step, STEPS)]! & (1 << lane)) === 0;

/** Keeps a way to a place in the table if it is the cheapest so far. */
function reach(at: number, price: number, via: number): void {
  if (price >= cost[at]!) return;
  cost[at] = price;
  first[at] = via;
}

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
  /** The car to chase: it closes up, nudges it and gets in its way. */
  quarry: Body | null = null;
  /** The quarry is not being driven along, stopped, spun or coasting: hold it there, never shove it. */
  holding = false;
  /** Seconds at the wheel, and until it reacts to the start signal. */
  private driven = 0;
  reaction = 0;
  /** The race is over for this driver at `line`; it then stops at `stop`, both in metres along the track. */
  finish: { readonly line: number; readonly stop: number } | null = null;
  private speed = 0;
  private wait = 0;
  private rng = new Rng(1);
  /** Seconds left of not paying attention. */
  private dreaming = 0;
  private pace = 0;
  /** Bit per lane and step: taken by someone else. */
  private readonly taken = new Uint8Array(STEPS + CHANGE + 1);

  constructor(
    public style: PilotStyle,
    private readonly route: Route,
  ) {}

  /** Past the finish: standing still is no reason to start again. */
  finished(self: Body): boolean {
    return this.finish !== null && self.s > this.finish.line;
  }

  /** Where it wants to stand after the finish. */
  parked(self: Body): boolean {
    return this.finished(self) && self.s > this.finish!.stop - 2;
  }

  /** 1 at the start of a race .. 0 when the field has spread out. */
  private get crowd(): number {
    return this.route.closed ? clamp(2 - this.driven / PACKED, 0, 1) : 0;
  }

  private lanesAt(s: number): readonly number[] {
    return this.route.lanes(s);
  }

  reset(s: number, x: number): void {
    this.goal = nearestLane(this.lanesAt(s), x);
    this.wait = this.dreaming = this.driven = 0;
    this.rng = new Rng(this.style.seed ?? 1).fork('pilot');
    this.speed = this.style.pace;
    Object.assign(this.controls, neutral());
  }

  drive(self: Body, all: readonly Obstacle[]): Controls {
    const { quarry } = this;
    this.driven += SIM_DT;
    const others = quarry ? all.filter((o) => o !== quarry) : all;
    const { style, route } = this;
    const lanes = this.lanesAt(self.s);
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
    const { finish } = this;
    if (finish && this.finished(self)) wanted = Math.min(wanted, Math.sqrt(this.grip * Math.max(0, finish.stop - self.s)));
    // Running wide in or after a bend: wait with the throttle until the car is back on its line.
    if (route.closed && Math.abs(line!.curvature(self.s - 8)) > 0.004) {
      const wide = (this.goalAt(self.s) - self.x) * Math.sign(line!.curvature(self.s - 8));
      wanted *= 1 - clamp((wide - 0.4) * 0.09, 0, 0.2);
    }
    // Last resort: something is right in front and the plan did not see it coming.
    for (const o of others) {
      // Cheapest look first: half of them are behind.
      if (o === self || o.s < self.s) continue;
      const gap = o.s - self.s - o.halfLength - self.halfLength;
      if (gap > 90) continue;
      if (Math.abs(o.x + o.vx * 0.3 - self.x - self.vx * 0.3) > o.halfWidth + self.halfWidth + 0.15) continue;
      const closing = self.speed - o.speed;
      if (closing > 0 && (closing * closing) / (2 * Math.max(0.5, gap - 2)) > 7) wanted = Math.min(wanted, o.speed - 2);
      else if (gap < 5) wanted = Math.min(wanted, o.speed);
    }

    const lead = quarry ? quarry.s - self.s : 0;
    const closing = quarry ? Math.max(0, self.speed - quarry.speed) : 0;
    const contact = quarry !== null && lead > -60 && lead < 45 + (closing * closing) / 11;
    if (contact) {
      // Behind it: a little faster, for a push, but slow enough to stop beside a car that stands. Level or in front:
      // let it run into the brake lights.
      const room = Math.max(0, lead - 5);
      const chase = lead > 0 ? quarry.speed + Math.min(14, 1.5 + room * 0.4, Math.sqrt(2 + 2 * 5.5 * room)) : quarry.speed * 0.75 - 1;
      wanted = Math.max(0, Math.min(chase, Math.max(wanted, Math.min(chase, pace))));
    }

    // Pull up short of a car to be held and stay there, or stand in front of it.
    const holding = contact && this.holding;
    const short = holding ? lead - self.halfLength - quarry.halfLength - 1 : 0;
    if (holding && (lead > 0 || quarry.speed < 8)) wanted = Math.min(wanted, lead > 0 ? Math.max(0, quarry.speed - 3) + Math.sqrt(8 * Math.max(0, short)) : 0);

    // The field is still packed: brake earlier for the car in front, and leave a gap.
    const { crowd } = this;
    if (crowd > 0) {
      for (const o of others) {
        if (o === self || o.s < self.s) continue;
        const gap = o.s - self.s - o.halfLength - self.halfLength;
        if (gap > 40 || Math.abs(o.x - self.x) > o.halfWidth + self.halfWidth + PACKED_ROOM * crowd) continue;
        wanted = Math.min(wanted, Math.sqrt(Math.max(0, o.speed) ** 2 + 2 * PACKED_BRAKES * Math.max(0, gap - PACKED_GAP * crowd)));
      }
    }

    const c = this.controls;
    const ahead = self.s + self.speed * (route.closed ? 0.2 : 0.12);
    let to = contact && Math.abs(lead) < 28 && lead !== 0 ? quarry.x : alone ? line!.offset(ahead) : this.goalAt(ahead);
    // Already there: no turning into it.
    if (holding && short < 3 && quarry.speed < 8) to = self.x;
    // What stands on the shoulder, on the right, is steered clear of, whoever is being chased.
    for (let i = 0; i < others.length; i++) {
      const o = others[i]!;
      if (!o.fixed || o.s + o.halfLength < self.s - self.halfLength || o.s - o.halfLength - self.s > self.speed * 2 + 25) continue;
      to = Math.min(to, o.x - o.halfWidth - self.halfWidth - 0.4);
    }
    const off = to - self.x;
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
    c.throttle = clamp((wanted - self.speed) * 0.4 + 0.5, 0, 1);
    c.brake = clamp((self.speed - wanted - 1) * 0.3, 0, 1);
    c.handbrake = this.driven < this.reaction || this.parked(self) || (holding && wanted === 0 && Math.abs(self.speed) < 2);
    if (c.handbrake) {
      c.throttle = 0;
      // At a standstill the brake pedal would mean reverse.
      c.brake = self.speed > 2 ? 1 : 0;
    }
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
    const slow = this.route.closed ? SLOW : SLOW_IN_TRAFFIC;
    this.note(self, others);
    for (const speed of [pace, pace * 0.9, pace * 0.8, pace * 0.7, pace * 0.6, ...slow]) {
      if (speed > pace) continue;
      const plan = this.plan(self, speed);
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

  private note(self: Body, others: readonly Obstacle[]): void {
    if (others.length * FIELDS > noted.length) noted = new Float64Array(2 * others.length * FIELDS);
    notes = 0;
    for (const o of others) {
      if (o === self) continue;
      const sin = Math.abs(Math.sin(o.yaw));
      const cos = Math.abs(Math.cos(o.yaw));
      noted[notes] = o.s;
      noted[notes + 1] = o.x;
      noted[notes + 2] = o.speed;
      noted[notes + 3] = o.vx;
      noted[notes + 4] = o.indicator ?? 0;
      noted[notes + 5] = cos * o.halfLength + sin * o.halfWidth + self.halfLength;
      noted[notes + 6] = cos * o.halfWidth + sin * o.halfLength + self.halfWidth;
      notes += FIELDS;
    }
  }

  /** Fewest lane changes that keep the car clear for the longest time at a given speed. */
  private plan(self: Body, speed: number): Plan {
    const lanes = this.lanesAt(self.s + 20);
    // The lane it is heading for may end before there.
    this.goal = Math.min(this.goal, lanes.length - 1);
    this.predict(self, speed);
    const { taken } = this;
    const here = nearestLane(lanes, self.x);
    /** A row of the table is one step. */
    const width = lanes.length;
    const size = (STEPS + CHANGE + 1) * width;
    if (size > cost.length) {
      cost = new Float64Array(size);
      first = new Uint8Array(size);
    }
    cost.fill(Infinity, 0, size);
    first.fill(here, 0, size);
    const moving = this.goal !== here || Math.abs(self.x - lanes[here]!) > 0.8;
    if (moving) {
      // Halfway between two lanes: finishing the change or going back both take a moment.
      const toGoal = clamp(Math.ceil((Math.abs(self.x - lanes[this.goal]!) / laneWidth(lanes)) * CHANGE), 1, CHANGE);
      cost[toGoal * width + this.goal] = 0;
      first[toGoal * width + this.goal] = this.goal;
      if (here !== this.goal) {
        cost[width + here] = 0.7;
        first[width + here] = here;
      }
    } else cost[here] = 0;

    let clear = 0;
    let goal = here;
    let least = Infinity;
    for (let step = 0; step <= STEPS; step++) {
      for (let lane = 0; lane < lanes.length; lane++) {
        const paid = cost[step * width + lane]!;
        if (paid === Infinity || !free(taken, step, lane)) continue;
        const via = first[step * width + lane]!;
        if (step > clear || (step === clear && paid < least)) {
          clear = step;
          least = paid;
          goal = via;
        }
        const starts = step === 0 && !moving;
        reach((step + 1) * width + lane, paid, starts ? lane : via);
        for (let to = lane - 1; to <= lane + 1; to += 2) {
          if (to < 0 || to >= width) continue;
          let open = true;
          for (let k = 0; k <= CHANGE && open; k++) open = free(taken, step + k, to) && (k > CHANGE - 2 || free(taken, step + k, lane));
          // Later changes cost a little less, so that it does not swerve before it has to.
          if (open) reach((step + CHANGE) * width + to, paid + 1 - step * 0.004, starts ? to : via);
        }
      }
    }
    return { goal, clear };
  }

  /** Which lanes are taken by someone at each step ahead, from what was noted about the others. */
  private predict(self: Body, speed: number): void {
    const { taken } = this;
    const caution = this.style.caution * (1 + PACKED_ROOM * this.crowd);
    const lanes = this.lanesAt(self.s + 20);
    // Staying in its lane, whoever is behind has to look out for itself: braking for it, two cars would crawl on together.
    const here = nearestLane(lanes, self.x);
    const leading = !this.route.closed && this.goal === here;
    const from = self.s;
    taken.fill(0);
    let s = from;
    let v = self.speed;
    for (let step = 0; step <= STEPS; step++) {
      const time = step * STEP;
      for (let o = 0; o < notes; o += FIELDS) {
        const at = noted[o]!;
        const pace = noted[o + 2]!;
        const long = noted[o + 5]!;
        const wide = noted[o + 6]!;
        // Room grows with the time ahead, because the guess gets worse.
        const room = (1.2 + 0.35 * time) * caution + Math.abs(v - pace) * 0.06;
        if (Math.abs(at + pace * time - s) > long + room) continue;
        const x = noted[o + 1]! + noted[o + 3]! * Math.min(time, 0.8);
        const drift = noted[o + 4]! * laneWidth(lanes);
        for (let lane = 0; lane < lanes.length; lane++) {
          if (leading && lane === here && at < from) continue;
          if (Math.abs(x - lanes[lane]!) < wide + 0.25 || (drift !== 0 && Math.abs(noted[o + 1]! + drift - lanes[lane]!) < wide)) taken[step]! |= 1 << lane;
        }
      }
      v += clamp(speed - v, -8 * STEP, 4.5 * STEP);
      s += v * STEP;
    }
  }
}
