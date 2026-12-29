import type { EventBus } from '../core/events';
import type { Rng } from '../core/rng';
import type { Track } from '../core/track';
import { HIGHWAY_TRAFFIC_WEIGHTS, TRAFFIC_SPECS, TRAFFIC_WEIGHTS } from '../core/vehicleSpecs';
import { collide, collideOn, hitBarriers, type Body, type Contact } from './contact';
import { CHARACTERS, driverOf, PAIR_VEHICLE, type Character, type Kind } from './drivers';
import { laneWidth, lanesOf, type Lanes } from './lanes';
import { TrafficCar } from './trafficCar';

/** How much traffic a kind of road has, and over what distance it lives: it comes and goes out of sight. */
interface Flow {
  readonly cars: number;
  readonly spawn: number;
  readonly lost: number;
}
const CITY: Flow = { cars: 12, spawn: 330, lost: 480 };
const FLOWS: Readonly<Partial<Record<string, Flow>>> = {
  city: CITY,
  // Rush hour: a car every 100 m or so in each lane.
  highway: { cars: 30, spawn: 640, lost: 860 },
  snow: { cars: 0, spawn: 330, lost: 480 },
};
const LOST_BEHIND = 90;
/** Cruising speed by lane on wide roads, from the slow lane on the right, m/s. */
const LANE_SPEED = [23.5, 27.5, 32, 37];
/** Free road between two cars at spawn, over all lanes, so traffic never starts as a wall. */
const SPAWN_GAP = 22;
/** The same between their bumpers. It counts for long vehicles, of which two would nearly touch at the distance above. */
const SPAWN_ROOM = 12;
/** Longer than this and a vehicle is driven as a heavy one is, whatever it weighs: a tow truck with its load. */
const LONG = 8;
/** As far ahead as cars count that would box a driver in with them. */
const BOXING = 30;
/** Cars closer than this along the road count as side by side when checking that a lane stays open. */
const ABREAST = 17;
/** A racer needs this much road free of the other two lanes to get from one gap to the next at speed. */
const LINE = 34;
/** How far ahead of a racer the road is kept passable. */
const CLEAR_AHEAD = 260;
/** Seconds a fast car has to be away from a lane for somebody to move into it, on top of their signalling. */
const CLEAR_SECONDS = 2.6;
/** Somebody this much faster is a fast car, m/s. */
const FAST = 12;
/** Seconds before its arrival, at the most, that a driver makes way for a fast car. */
const YIELD_FROM = 9;
/** And before a patrol car's, which closes in more slowly. */
const SIREN_FROM = 12;
/** Cars from which the road has a pair racing each other. */
const PAIR_FROM = 8;
/** The pair race while they are this close, m. */
const TOGETHER = 70;
/** New cars keep this far ahead of an opponent, m. */
const RIVAL_ROOM = 110;
/** Nobody eases off below this far ahead of a slow player, m/s. */
const SLOWEST = 18;
/** Metres left to something that stands, at the least. */
const STOP_SHORT = 11;
/** Metres in front that a standing car needs to steer out. */
const PULL_OUT = 6;
/** Seconds of headlights flashing. */
const FLASH = 1.2;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** What a driver is like. Follows from the car type and its variant, so a recycled car has its own character. */
interface Driver {
  kind: Kind;
  /** Id of the other of a pair, or -1. */
  mate: number;
  cruise: number;
  /** Seconds of distance kept. */
  headway: number;
  /** How readily they change lanes, 0..1. */
  restless: number;
  /** Seconds until the next look at the other lanes. */
  think: number;
  /** Seconds left of signalling before moving over. */
  signal: number;
  goal: number;
  /** Seconds of flinching after a near miss. */
  startled: number;
  /** Extra speed while making room for a racer, m/s. */
  hurry: number;
  /** What the feet are doing, m/s². */
  accel: number;
  /** Seconds left before going back, after making way. */
  stay: number;
  /** Seconds left of the warning lights. */
  warn: number;
  /** Seconds until the next dab of the brakes; below 0 the foot is on them. */
  dab: number;
  /** Seconds until this driver can be annoyed again. */
  calm: number;
}

/** The free road to the nearest thing, its speed, and how long its brake lights have been on. */
interface Gap {
  gap: number;
  speed: number;
  braked: number;
}

const gapScratch = (): Gap => ({ gap: 0, speed: 0, braked: 0 });
/**
 * Answers of `nearest`, written over by the next question, so that the many looks of every step leave nothing behind.
 * Outside the class, so that a rewind does not copy them. `safe` has two of its own, because a driver who asks whether a
 * lane is safe is still holding the other answers.
 */
const LEAD = gapScratch();
const BEHIND = gapScratch();
const THERE = gapScratch();
const SAFE_FRONT = gapScratch();
const SAFE_BACK = gapScratch();

/**
 * The traffic cars and after them the racers, one row of numbers each, noted at the start of a step and kept up to date
 * through it. Every driver looks at all the others several times over, and asking the cars themselves was most of the
 * work of a step. Outside the class like the answers above.
 */
const S = 0;
const X = 1;
const SPEED = 2;
const HALF_LENGTH = 3;
const HALF_WIDTH = 4;
/** Metres less of free road behind or in front of one that stands at an angle. */
const SKEW = 5;
const BRAKED = 6;
/** Of traffic only: its lane, the lane it is heading for, and its cruising speed, 0 as a wreck. */
const LANE = 7;
const GOAL = 8;
const CRUISE = 9;
const ROW = 10;
let rows = new Float64Array(48 * ROW);

const skew = (yaw: number, halfLength: number, halfWidth: number) => Math.abs(Math.sin(yaw)) * (halfLength - halfWidth) * 0.3;

/** Ground traffic: every car holds its own speed, keeps its distance, signals, changes lanes and avoids wrecks. */
export class Traffic {
  readonly cars: TrafficCar[] = [];
  /** Those of the racers that have their blue lights on. */
  readonly sirens: Body[] = [];
  private readonly drivers = new Map<TrafficCar, Driver>();
  private rng!: Rng;
  private clock = 0;
  /** The car that appeared last out of sight, and how many more are to follow close behind it. */
  private last = -1;
  private following = 0;
  readonly lanes: Lanes;
  readonly flow: Flow;
  private readonly barrier?: (s: number, side: -1 | 1) => number;

  constructor(
    private readonly bus: EventBus,
    private readonly track?: Track,
    /** Speed at which a driver takes the road ahead of s, m/s. */
    private readonly bends: (s: number) => number = () => Infinity,
  ) {
    this.lanes = lanesOf(track);
    this.flow = FLOWS[track?.map ?? 'city'] ?? CITY;
    if (track) this.barrier = (s, side) => track.edge(s, side) + side * track.runoff;
  }

  reset(rng: Rng, count: number, s: number): void {
    this.rng = rng;
    this.cars.length = 0;
    this.drivers.clear();
    this.clock = this.following = 0;
    this.last = -1;
    // Nothing to hit in the first seconds. Then groups and open stretches.
    for (let id = 0; id < count; id++) {
      const share = id / count;
      const wave = share + (0.8 * Math.sin(share * 6 * Math.PI)) / (6 * Math.PI);
      const car = this.add(id);
      if (id < 2 && count >= PAIR_FROM) this.drivers.get(car)!.mate = 1 - id;
      this.spawn(car, s + 110 + wave * (this.flow.spawn - 40));
      if (id === 1 && count >= PAIR_FROM) this.beside(car, this.cars[0]!);
    }
  }

  add(id: number): TrafficCar {
    const car = new TrafficCar(id);
    this.cars.push(car);
    this.drivers.set(car, { kind: 'commuter', mate: -1, cruise: 25, headway: 1, restless: 0.5, think: 0, signal: 0, goal: 1, startled: 0, hurry: 0, accel: 0, stay: 0, warn: 0, dab: 9, calm: 0 });
    return car;
  }

  remember(): void {
    for (const car of this.cars) car.remember();
  }

  /** `racers` are the cars driven by the player, first, and by opponents. */
  step(dt: number, racers: readonly Body[]): void {
    const player = racers[0]!;
    if (this.clock++ % 30 === 0) this.makeRoom(racers);
    this.lineUp(racers);
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i]!;
      const driver = this.drivers.get(car)!;
      if (this.gone(car, player)) {
        this.replace(car, driver, racers);
        // It has moved, and may have moved or slowed others.
        this.lineUp(racers);
      }
      car.remember();
      driver.startled = Math.max(0, driver.startled - dt);
      driver.stay = Math.max(0, driver.stay - dt);
      driver.warn = Math.max(0, driver.warn - dt);
      driver.calm = Math.max(0, driver.calm - dt);
      if (car.wrecked) {
        car.hazard = 0;
        car.step(dt, 0, car.x, this.track);
        this.note(i, car, driver);
        continue;
      }
      const lanes = this.lanes(car.s);
      // Whoever is still in a lane when it ends has to squeeze over.
      if (car.lane >= lanes.length) car.lane = driver.goal = lanes.length - 1;
      if (driver.goal >= lanes.length) driver.goal = car.lane;
      const character = CHARACTERS[driver.kind];
      if (character.wanders > 0 && driver.startled === 0) car.offset = this.wander(car, character.wanders, lanes);
      this.steer(dt, car, driver, racers);
      // Drivers judge distances 30 times a second, in turn.
      if ((this.clock + car.id) % 4 === 0) {
        driver.accel = this.pedals(car, driver, racers);
        this.cutUp(car, driver, racers);
      }
      let accel = driver.accel - (driver.startled > 0 ? 2.5 : 0);
      if (character.dabs) {
        driver.dab -= dt;
        if (driver.dab < -0.5) driver.dab = this.rng.range(3, 8);
        else if (driver.dab < 0) accel = Math.min(accel, -2.2);
      }
      car.hazard = driver.warn > 0 && driver.goal === car.lane ? 1 : 0;
      car.step(dt, accel, lanes[car.lane]! + car.offset, this.track);
      this.note(i, car, driver);
    }
  }

  private lineUp(racers: readonly Body[]): void {
    const { cars } = this;
    const size = (cars.length + racers.length) * ROW;
    if (size > rows.length) rows = new Float64Array(2 * size);
    for (let i = 0; i < cars.length; i++) this.note(i, cars[i]!, this.drivers.get(cars[i]!)!);
    // The racers do not move while the traffic does.
    for (let i = 0; i < racers.length; i++) {
      const r = racers[i]!;
      const row = (cars.length + i) * ROW;
      rows[row + S] = r.s;
      rows[row + X] = r.x;
      rows[row + SPEED] = r.speed;
      rows[row + HALF_LENGTH] = r.halfLength;
      rows[row + HALF_WIDTH] = r.halfWidth;
      rows[row + SKEW] = skew(r.yaw, r.halfLength, r.halfWidth);
      rows[row + BRAKED] = 0;
    }
  }

  private note(i: number, car: TrafficCar, driver: Driver): void {
    const row = i * ROW;
    const { length, width } = car.spec;
    rows[row + S] = car.s;
    rows[row + X] = car.x;
    rows[row + SPEED] = car.speed;
    rows[row + HALF_LENGTH] = length / 2;
    rows[row + HALF_WIDTH] = width / 2;
    rows[row + SKEW] = skew(car.yaw, length / 2, width / 2);
    rows[row + BRAKED] = car.braked;
    rows[row + LANE] = car.lane;
    rows[row + GOAL] = driver.goal;
    rows[row + CRUISE] = car.wrecked ? 0 : driver.cruise;
  }

  /** Out of reach of the player, so that it can come again somewhere else. */
  private gone(car: TrafficCar, player: Body): boolean {
    const ahead = car.s - player.s;
    return (car.wrecked && car.stopped > 8 && ahead < -20) || ahead < -LOST_BEHIND || ahead > this.flow.lost;
  }

  /** Brings a car back onto the road. A pair stays together: the first to drop out waits for the other. */
  private replace(car: TrafficCar, driver: Driver, racers: readonly Body[]): void {
    const player = racers[0]!;
    const mate = driver.mate < 0 ? null : this.cars[driver.mate]!;
    if (mate && !car.wrecked && !mate.wrecked && Math.abs(mate.s - car.s) < TOGETHER && !this.gone(mate, player)) return;
    this.recycle(car, player, racers);
    if (mate && this.gone(mate, player)) this.beside(mate, car);
  }

  /** Puts the other of a pair next to the first, a little behind. */
  private beside(car: TrafficCar, first: TrafficCar): void {
    const s = first.s - 9;
    const lanes = this.lanes(s);
    const lane = Math.min(first.lane > 0 ? first.lane - 1 : 1, lanes.length - 1);
    let taken = 1 << lane;
    for (const o of this.cars) if (o !== car && Math.abs(o.s - s) < LINE) taken |= 1 << o.lane;
    if (taken === (1 << lanes.length) - 1) return;
    for (const o of this.cars) if (o !== car && o !== first && o.lane === lane && Math.abs(o.s - s) < SPAWN_ROOM + o.halfLength + car.halfLength) return;
    const driver = this.drivers.get(car)!;
    car.lane = driver.goal = lane;
    car.place(s, lanes[lane]!, first.speed);
    this.settle(car);
  }

  /** Where in its lane a wandering driver is by now, never over the line. */
  private wander(car: TrafficCar, much: number, lanes: readonly number[]): number {
    const room = Math.max(0, laneWidth(lanes) / 2 - car.halfWidth - 0.1) * much;
    return room * (0.75 * Math.sin(car.s / 21 + car.variant * 40) + 0.25 * Math.sin(car.s / 8.3 + car.variant * 17));
  }

  /** Somebody who squeezes in right in front gets the headlights, and often the horn. */
  private cutUp(car: TrafficCar, driver: Driver, racers: readonly Body[]): void {
    if (driver.calm > 0) return;
    for (let i = 0; i < racers.length; i++) {
      const r = racers[i]!;
      const ahead = r.s - car.s - r.halfLength - car.halfLength;
      if (ahead < 0 || ahead > 9 || r.speed < 8 || Math.abs(r.x - car.x) > 1.8 || Math.abs(r.vx) < 1.5) continue;
      car.flash = FLASH;
      driver.calm = 5;
      if (this.rng.chance(0.6)) this.bus.emit('game:honk', { trafficId: car.id, x: car.x, s: car.s });
      return;
    }
  }

  /**
   * Keeps a line open for whoever comes up fast. Where three cars within one gap's length take all lanes, the one that
   * needs the least to get out of step with its neighbours speeds up or drops back, long before the racer is there.
   */
  private makeRoom(racers: readonly Body[]): void {
    const { cars } = this;
    for (const car of cars) this.drivers.get(car)!.hurry = 0;
    const ahead = cars
      .filter((c) => racers.some((r) => r.speed > 32 && c.s > r.s - 5 && c.s - r.s < CLEAR_AHEAD))
      .sort((a, b) => a.s - b.s);
    for (let i = 0; i + 2 < ahead.length; i++) {
      const lanes = this.lanes(ahead[i]!.s);
      const group = [ahead[i]!];
      let taken = 1 << ahead[i]!.lane;
      for (let j = i + 1; j < ahead.length && ahead[j]!.s - ahead[i]!.s < LINE; j++) {
        group.push(ahead[j]!);
        taken |= 1 << ahead[j]!.lane;
      }
      if (taken !== (1 << lanes.length) - 1) continue;
      const able = group.filter((c) => !c.wrecked && c.loose === 0);
      const last = able[0];
      const first = able[able.length - 1];
      if (last && last !== first) this.drivers.get(last)!.hurry = -5;
      if (first) this.drivers.get(first)!.hurry = 7;
    }
  }

  /** The speed of the slowest of the cars just ahead that, with this one, would take every lane; else no limit. */
  private boxing(car: TrafficCar): number {
    const lanes = this.lanes(car.s);
    let taken = 1 << car.lane;
    let slowest = Infinity;
    const { s } = car;
    for (let row = 0, end = this.cars.length * ROW; row < end; row += ROW) {
      const ahead = rows[row + S]! - s;
      if (ahead < 6 || ahead > BOXING) continue;
      taken |= 1 << rows[row + LANE]!;
      slowest = Math.min(slowest, rows[row + SPEED]!);
    }
    return taken === (1 << lanes.length) - 1 ? Math.max(SLOWEST, slowest) : Infinity;
  }

  /** Contacts among traffic and with the barriers. */
  contacts(): void {
    const { cars } = this;
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i]!;
      const { speed, vx } = a;
      const wall = hitBarriers(a, this.barrier);
      if (wall) {
        a.hurt(Math.hypot(a.speed - speed, a.vx - vx));
        this.bus.emit('game:contact', { ...wall, player: false });
      }
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j]!;
        // A cheap look first: twice the length of a bus, because the inside of a bend is shorter.
        if (Math.abs(a.s - b.s) > 24) continue;
        const hit = this.bump(a, b);
        if (hit) this.bus.emit('game:contact', { ...hit, player: false });
      }
    }
  }

  /** Contact where the cars really are, on this track. */
  touch(a: Body, b: Body): Contact | null {
    return this.track ? collideOn(this.track, a, b) : collide(a, b);
  }

  /** A contact with a traffic car in it: the drivers of the traffic feel the change in speed it caused. */
  bump(a: Body, b: TrafficCar): Contact | null {
    const aSpeed = a.speed;
    const aVx = a.vx;
    const bSpeed = b.speed;
    const bVx = b.vx;
    const hit = this.touch(a, b);
    if (hit) {
      if (a instanceof TrafficCar) a.hurt(Math.hypot(a.speed - aSpeed, a.vx - aVx));
      b.hurt(Math.hypot(b.speed - bSpeed, b.vx - bVx));
    }
    return hit;
  }

  /** The driver flinches away from something that passed very close, and brakes. */
  startle(car: TrafficCar, fromX: number): void {
    if (car.wrecked) return;
    const driver = this.drivers.get(car)!;
    if (driver.startled === 0 && this.rng.chance(0.6)) this.bus.emit('game:honk', { trafficId: car.id, x: car.x, s: car.s });
    driver.startled = 0.7;
    car.flash = FLASH;
    const away = Math.sign(car.x - fromX) || 1;
    const lanes = this.lanes(car.s);
    car.offset = clamp(car.x - lanes[car.lane]! + away * 0.6, -0.9, 0.9);
  }

  /** Nearest thing ahead or behind that overlaps a strip of road, with the free gap to it. */
  private nearest(out: Gap, car: TrafficCar, x: number, direction: 1 | -1, racers: readonly Body[], margin = 0.25): Gap {
    const { cars } = this;
    const { s, halfLength, halfWidth } = car;
    let gap = 300;
    let speed = Infinity;
    let braked = 0;
    for (let i = 0, row = 0, count = cars.length + racers.length; i < count; i++, row += ROW) {
      const ds = (rows[row + S]! - s) * direction;
      if (ds < 0 || Math.abs(rows[row + X]! - x) > rows[row + HALF_WIDTH]! + halfWidth + margin) continue;
      const free = ds - rows[row + HALF_LENGTH]! - halfLength - rows[row + SKEW]!;
      if (free < gap && cars[i] !== car) {
        gap = free;
        speed = rows[row + SPEED]!;
        braked = rows[row + BRAKED]!;
      }
    }
    out.gap = gap;
    out.speed = speed;
    out.braked = braked;
    return out;
  }

  /**
   * Seconds until somebody much faster arrives from behind in the strip of road at x, or is beside this car there.
   * A patrol car on the move counts as much faster, whatever its speed.
   */
  private arrival(car: TrafficCar, x: number, racers: readonly Body[]): number {
    let soonest = Infinity;
    for (let i = 0; i < racers.length; i++) {
      const r = racers[i]!;
      let closing = r.speed - car.speed;
      if (r.speed > SLOWEST && this.sirens.includes(r)) closing = Math.max(closing, FAST);
      if (closing < FAST) continue;
      const long = r.halfLength + car.halfLength;
      const behind = car.s - r.s - long;
      const wide = r.halfWidth + car.halfWidth + 0.4;
      // Where it is, and where it is drifting to.
      if (behind < -2 * long || (Math.abs(r.x - x) > wide && Math.abs(r.x + r.vx - x) > wide)) continue;
      soonest = Math.min(soonest, Math.max(0, behind) / closing);
    }
    return soonest;
  }

  /** Intelligent Driver Model, with the free road and the car ahead taken separately: a smooth acceleration that settles at the cruising speed or at a safe distance. */
  private pedals(car: TrafficCar, driver: Driver, racers: readonly Body[]): number {
    const mate = driver.mate < 0 ? null : this.cars[driver.mate]!;
    const racing = mate !== null && !mate.wrecked && Math.abs(mate.s - car.s) < TOGETHER;
    let wish = driver.cruise + driver.hurry;
    // The pair take turns at being in front.
    if (racing) wish += 5 * Math.sin((this.clock / 1680) * 2 * Math.PI + car.id * Math.PI) + clamp((mate.s - car.s) * 0.12, -3, 3);
    // Out of sight ahead, nobody runs away from a slow player, or they would have to be brought back all the time.
    if (car.s - racers[0]!.s > this.flow.spawn * 0.7) wish = Math.min(wish, Math.max(SLOWEST, racers[0]!.speed - 4));
    let cruise = Math.min(wish, this.bends(car.s) * CHARACTERS[driver.kind].bends);
    const behind = this.nearest(BEHIND, car, car.x, -1, racers);
    // When cars side by side fill the road, the slow one falls back and the fast one pulls away, so it always opens up.
    // With someone on the bumper and nowhere to go, most people drive a little faster.
    const rank = this.rankInWall(car, driver.cruise);
    if (rank !== 0) cruise += rank * 6;
    else if (!racing && this.paired(car)) cruise -= 2.5;
    else if (behind.gap < 14 && behind.speed < 200 && behind.speed > car.speed - 3 && driver.kind !== 'careful') cruise += 4;
    // Nobody drives up into the last free lane beside others: a gap stays open behind them.
    const hold = rank === 0 ? this.boxing(car) - 3 : Infinity;
    cruise = Math.min(cruise, Math.max(hold, car.speed));
    const free = 1 - (Math.max(0, car.speed) / cruise) ** 4;
    let accel = 2.2 * free;
    // Over that limit they ease back, without slamming on the brakes in an empty lane.
    if (car.speed > hold) accel = Math.min(accel, -3.5);
    const follow = (gap: number, speed: number) => {
      const closing = car.speed - speed;
      // Short of something that stands, there has to be room to pull out.
      const wanted = (speed < 1.5 ? STOP_SHORT : 3) + Math.max(0, car.speed * driver.headway + (car.speed * closing) / (2 * Math.sqrt(2.2 * 4)));
      accel = Math.min(accel, 2.2 * (1 - (wanted / Math.max(0.5, gap)) ** 2));
    };
    const lead = this.nearest(LEAD, car, car.x, 1, racers);
    if (lead.gap < 150) follow(lead.gap, lead.speed);
    // Brake lights ahead: the foot goes on them too, one car after the other.
    if (lead.braked > 0.25 && lead.gap < 8 + car.speed * 1.2) accel = Math.min(accel, -1.8);
    // Something stands there: warn whoever comes behind.
    if (lead.speed < 3 && lead.gap < 130) driver.warn = 1.5;
    const lanes = this.lanes(car.s);
    if (driver.goal !== car.lane || Math.abs(car.x - lanes[car.lane]!) > 1) {
      const there = this.nearest(THERE, car, lanes[driver.goal]!, 1, racers);
      if (there.gap < 60) follow(there.gap + 4, there.speed);
      // A car turns only as it rolls: from a standstill it creeps out.
      if (car.speed < 3 && there.gap > 2 && lead.gap > 0.5) accel = Math.max(accel, 0.9);
    }
    return clamp(accel, -8.5, 2.5);
  }

  /** Decides on lane changes: look, signal, look again, go. */
  private steer(dt: number, car: TrafficCar, driver: Driver, racers: readonly Body[]): void {
    const lanes = this.lanes(car.s);
    const character: Character = CHARACTERS[driver.kind];
    const settled = Math.abs(car.x - lanes[car.lane]! - car.offset) < 0.5;
    if (settled && driver.startled === 0) car.offset *= Math.exp(-dt * 1.5);
    if (driver.goal !== car.lane) {
      driver.signal -= dt;
      if (driver.signal > 0) return;
      const jammed = car.speed < 4;
      if (this.safe(car, driver.goal, racers, jammed ? 0.5 : 1, CLEAR_SECONDS, jammed)) car.lane = driver.goal;
      else driver.goal = car.lane;
      return;
    }
    if (!settled) return;
    car.indicator = 0;
    driver.think -= dt;
    if (driver.think > 0 || driver.hurry !== 0) return;
    driver.think = this.rng.range(character.think[0], character.think[1]);
    // Some drivers make way for anybody fast. In a chase nobody does for the one on the run: they make way for the
    // blue lights behind him, so that the patrol is not held up.
    const chase = this.sirens.length > 0;
    const patrol = chase && car.s < racers[0]!.s && this.arrival(car, car.x, this.sirens) <= SIREN_FROM;
    if ((patrol || (!chase && character.yields && car.mass <= 5000)) && this.makeWay(car, driver, character, racers, patrol ? SIREN_FROM : YIELD_FROM)) return;

    const lead = this.nearest(LEAD, car, car.x, 1, racers);
    const behind = this.nearest(BEHIND, car, car.x, -1, racers);
    const blocked = lead.gap < 130 && lead.speed < 4;
    const slowed = lead.gap < character.impatient[0] && lead.speed < driver.cruise - character.impatient[1];
    const pressed = behind.gap < 18 && behind.speed > car.speed - 1 && behind.speed < 200;
    const whim = this.rng.chance(0.03 * driver.restless);
    // The lane ends ahead: move over in good time.
    if (car.lane >= this.lanes(car.s + 160).length && this.safe(car, car.lane - 1, racers, 1, CLEAR_SECONDS)) return this.signal(car, driver, car.lane - 1, 0.8);
    if (driver.stay > 0 && !blocked) return;
    // Keep right unless overtaking: everybody slow on a wide road, and some wherever they are.
    const slow = character.keepsRight || (lanes.length > 3 && driver.cruise < this.laneSpeed(car.lane, lanes.length) - 3);
    if (slow && !slowed && !blocked && car.lane + 1 < lanes.length) {
      if (this.nearest(THERE, car, lanes[car.lane + 1]!, 1, racers).gap > 70 && this.safe(car, car.lane + 1, racers, 2, character.signal + CLEAR_SECONDS)) return this.signal(car, driver, car.lane + 1, character.signal);
    }
    if (!blocked && !whim && !(slowed && this.rng.chance(0.3 + 0.6 * driver.restless)) && !(pressed && this.rng.chance(0.55))) return;

    // Standing in a queue, anybody takes any way out, even the last free lane: they leave it again at once.
    const jammed = blocked && car.speed < 4;
    const heavy = (car.mass > 5000 || car.halfLength > LONG / 2) && !jammed && lanes.length > 3;
    const seconds = blocked ? 0.8 : character.signal;
    let best = car.lane;
    let room = lead.gap + (blocked ? 0 : 12);
    for (let lane = car.lane - 1; lane <= car.lane + 1; lane += 2) {
      if (lane < 0 || lane >= lanes.length || (heavy && lane < lanes.length - 2) || !this.safe(car, lane, racers, jammed ? 0.5 : character.caution, seconds + CLEAR_SECONDS, jammed)) continue;
      const there = this.nearest(THERE, car, lanes[lane]!, 1, racers);
      const free = there.gap + (whim || pressed ? 25 : 0);
      if (free > room) {
        room = free;
        best = lane;
      }
    }
    if (best === car.lane) return;
    this.signal(car, driver, best, seconds);
  }

  /**
   * Somebody fast is coming from far behind: move over, to the slow side if possible. Only with time for the indicator
   * and the whole change before they are here; otherwise they are best left to go round a car that holds its lane.
   */
  private makeWay(car: TrafficCar, driver: Driver, character: Character, racers: readonly Body[], from: number): boolean {
    const due = this.arrival(car, car.x, racers);
    const needed = character.signal + CLEAR_SECONDS + 0.8;
    if (due < needed || due > from) return false;
    const lanes = this.lanes(car.s);
    for (let lane = car.lane + 1; lane >= car.lane - 1; lane -= 2) {
      if (lane < 0 || lane >= lanes.length || (car.mass > 5000 && lanes.length > 3 && lane < lanes.length - 2) || !this.safe(car, lane, racers, 1.2, needed)) continue;
      driver.stay = due + 2;
      this.signal(car, driver, lane, character.signal);
      return true;
    }
    return false;
  }

  private signal(car: TrafficCar, driver: Driver, lane: number, seconds: number): void {
    driver.goal = lane;
    driver.signal = seconds;
    car.indicator = lane > car.lane ? 1 : -1;
  }

  /** What people drive in a lane of a wide road. */
  private laneSpeed(lane: number, count: number): number {
    return LANE_SPEED[Math.min(LANE_SPEED.length - 1, count - 1 - lane)]!;
  }

  /** Room in a lane for a change, also for someone coming up fast from behind, who must be `seconds` away. */
  private safe(car: TrafficCar, lane: number, racers: readonly Body[], caution: number, seconds: number, jammed = false): boolean {
    // Standing too close behind something, a car would only end up across two lanes.
    if (jammed && this.nearest(SAFE_FRONT, car, car.x, 1, racers).gap < PULL_OUT) return false;
    const x = this.lanes(car.s)[lane]!;
    const front = this.nearest(SAFE_FRONT, car, x, 1, racers, 0.4);
    const back = this.nearest(SAFE_BACK, car, x, -1, racers, 0.4);
    if (front.gap < 5 * caution + Math.max(0, car.speed - front.speed) * 1.5) return false;
    if (back.gap < 5 * caution + (Number.isFinite(back.speed) ? Math.max(0, back.speed - car.speed) * 1.7 : 0)) return false;
    // Nobody moves over to stop behind something that stands.
    if (front.speed < 3 && front.gap < (jammed ? STOP_SHORT : 45)) return false;
    return !this.wanted(car, lane) && this.arrival(car, x, racers) >= seconds && (jammed || !this.closesRoad(car, lane));
  }

  /** Whether somebody close by is already on the way into that lane, though not there yet. */
  private wanted(car: TrafficCar, lane: number): boolean {
    const { cars } = this;
    for (let i = 0, row = 0; i < cars.length; i++, row += ROW) {
      if ((rows[row + LANE] !== lane && rows[row + GOAL] !== lane) || cars[i] === car) continue;
      const room = rows[row + HALF_LENGTH]! + car.halfLength + 4;
      const ds = rows[row + S]! - car.s;
      const speed = rows[row + SPEED]!;
      if (ds < room + Math.max(0, car.speed - speed) * 1.5 && -ds < room + Math.max(0, speed - car.speed) * 1.7) return true;
    }
    return false;
  }

  /** Nobody appears faster than they could still stop behind a car in their lane, whether it is this one or another. */
  private settle(car: TrafficCar): void {
    for (const o of this.cars) {
      if (o === car || o.lane !== car.lane || Math.abs(o.s - car.s) > 120) continue;
      const [rear, front] = o.s < car.s ? [o, car] : [car, o];
      const gap = front.s - rear.s - front.halfLength - rear.halfLength;
      rear.speed = Math.min(rear.speed, front.speed + Math.sqrt(6 * Math.max(0, gap - 6)));
    }
  }

  /** Driving beside another car, slightly behind it: the one who drops back, so that a gap opens. */
  private paired(car: TrafficCar): boolean {
    const { cars } = this;
    for (let i = 0, row = 0; i < cars.length; i++, row += ROW) {
      const ahead = rows[row + S]! - car.s;
      if (ahead < 0 || ahead >= 9 || (ahead === 0 && cars[i]!.id <= car.id)) continue;
      const aside = Math.abs(rows[row + X]! - car.x);
      if (aside < 5.5 && aside > 2) return true;
    }
    return false;
  }

  /** -1 for the slowest and 1 for the fastest driver of a group that fills all lanes; 0 for everyone else. */
  private rankInWall(car: TrafficCar, cruise: number): -1 | 0 | 1 {
    const lanes = this.lanes(car.s);
    let taken = 1 << car.lane;
    let slower = 0;
    let faster = 0;
    const { cars } = this;
    for (let i = 0, row = 0; i < cars.length; i++, row += ROW) {
      if (Math.abs(rows[row + S]! - car.s) > ABREAST || cars[i] === car) continue;
      taken |= 1 << rows[row + LANE]!;
      if (rows[row + CRUISE]! < cruise) slower++;
      else faster++;
    }
    if (taken !== (1 << lanes.length) - 1) return 0;
    return faster === 0 ? 1 : slower === 0 ? -1 : 0;
  }

  /** Whether this car in that lane would leave no line past the cars around it. */
  private closesRoad(car: TrafficCar, lane: number): boolean {
    const lanes = this.lanes(car.s);
    let taken = 1 << lane;
    const { cars } = this;
    for (let n = 0, row = 0; n < cars.length; n++, row += ROW) {
      if (Math.abs(rows[row + S]! - car.s) > LINE || cars[n] === car) continue;
      for (let i = 0; i < lanes.length; i++) if (Math.abs(rows[row + X]! - lanes[i]!) < rows[row + HALF_WIDTH]! + 1.3) taken |= 1 << i;
      taken |= 1 << rows[row + GOAL]!;
    }
    return taken === (1 << lanes.length) - 1;
  }

  private recycle(car: TrafficCar, player: Body, racers: readonly Body[]): void {
    // Past a slow or standing player, traffic arrives from behind; otherwise it comes out of the haze.
    if (player.speed < 18) {
      this.spawn(car, player.s - LOST_BEHIND + 5, -1);
      if (car.s > player.s - LOST_BEHIND) return;
    }
    this.spawn(car, player.s + this.flow.spawn, 1, racers);
  }

  /**
   * Where the next car appears beyond `out`, which is out of sight: close behind the last one, or after an open stretch,
   * so that traffic comes in waves. Never just in front of an opponent.
   */
  private waved(car: TrafficCar, out: number, racers: readonly Body[]): number {
    const far = out - this.flow.spawn + this.flow.lost - 60;
    const last = this.last < 0 || this.last === car.id ? null : this.cars[this.last]!;
    this.last = car.id;
    let s = out;
    if (this.following > 0) {
      this.following--;
      if (last) s = last.s + this.rng.range(20, 34);
    } else {
      this.following = 1 + this.rng.int(this.flow === CITY ? 3 : 5);
      if (last) s = last.s + this.rng.range(110, 220);
    }
    if (s >= out && s <= far && this.pastRivals(s, racers) === s) return s;
    const past = this.pastRivals(out, racers);
    // Far beyond the end of the road in use it would only be brought back again at once.
    return past <= far + 40 ? past : out;
  }

  /** The first place from s on that is not just in front of an opponent. */
  private pastRivals(s: number, racers: readonly Body[]): number {
    for (let i = 1; i < racers.length; i++) {
      const r = racers[i]!;
      if (s <= r.s - 15 || s >= r.s + RIVAL_ROOM) continue;
      s = r.s + RIVAL_ROOM;
      // Look at all of them again: it only ever moves forward.
      i = 0;
    }
    return s;
  }

  /** With `racers` given, the car joins the waves of traffic that come towards the player. */
  private spawn(car: TrafficCar, around: number, direction: 1 | -1 = 1, racers?: readonly Body[]): void {
    const { rng } = this;
    const driver = this.drivers.get(car)!;
    const weights = this.track?.map === 'highway' ? HIGHWAY_TRAFFIC_WEIGHTS : TRAFFIC_WEIGHTS;
    let roll = rng.range(0, weights.reduce((a, b) => a + b, 0));
    car.type = Math.max(0, weights.findIndex((w) => (roll -= w) < 0));
    if (driver.mate >= 0) car.type = TRAFFIC_SPECS.findIndex((spec) => spec.name === PAIR_VEHICLE);
    car.variant = rng.next();
    const { mass, length } = TRAFFIC_SPECS[car.type]!;
    const heavy = mass > 5000 || length > LONG;
    driver.kind = driver.mate >= 0 ? 'pair' : driverOf(TRAFFIC_SPECS[car.type]!.name, (car.variant * 7.31) % 1);
    const character = CHARACTERS[driver.kind];
    let s = (racers ? this.waved(car, around, racers) : around) + rng.range(0, direction > 0 ? (racers ? 8 : 40) : 4);
    const lanes = this.lanes(s);
    const wide = lanes.length > 3;
    const last = lanes.length - 1;
    if (wide) car.lane = heavy || character.keepsRight ? last - rng.int(2) : driver.kind === 'hurried' || driver.kind === 'pair' ? rng.int(2) : rng.int(lanes.length);
    // In the city trucks and buses keep to the outer lanes.
    else car.lane = heavy || rng.chance(0.3) ? (rng.chance(0.5) ? 0 : last) : rng.int(lanes.length);
    // Never the third lane beside two others.
    const shuts = (lane: number) => {
      const taken = this.cars.filter((o) => o !== car && Math.abs(o.s - s) < LINE).map((o) => o.lane);
      return new Set([...taken, lane]).size === lanes.length;
    };
    // Room to every car in a narrow road, to those in the same lane on a wide one.
    const blocked = () => this.cars.some((o) => o !== car && (!wide || o.lane === car.lane) && Math.abs(o.s - s) < Math.max(SPAWN_GAP, SPAWN_ROOM + o.halfLength + car.halfLength));
    while (direction > 0 && blocked()) s += SPAWN_GAP / 2;
    if (direction < 0 && blocked()) s = around - LOST_BEHIND;
    // Slow ones take the free lane nearest their side.
    const slowSide = heavy || character.keepsRight;
    if (shuts(car.lane)) {
      const free = lanes.findIndex((_, i) => !shuts(slowSide ? last - i : i));
      car.lane = Math.max(0, slowSide && free >= 0 ? last - free : free);
    }
    while (direction > 0 && blocked()) s += SPAWN_GAP / 2;
    const speeds = wide ? character.wide : character.city;
    const own = (car.variant * 13.7) % 1;
    driver.cruise = speeds ? speeds[0] + own * (speeds[1] - speeds[0]) : this.laneSpeed(car.lane, lanes.length) - 1.5 + own * 4;
    driver.headway = rng.range(character.headway[0], character.headway[1]);
    driver.restless = rng.range(character.restless[0], character.restless[1]);
    driver.think = rng.range(0, 1);
    driver.signal = driver.startled = driver.hurry = driver.accel = driver.stay = driver.warn = driver.calm = 0;
    driver.dab = rng.range(1, 8);
    car.lane = Math.min(car.lane, this.lanes(s).length - 1);
    driver.goal = car.lane;
    // From behind, gently: a standing player is in the way.
    car.place(s, this.lanes(s)[car.lane]!, direction > 0 ? driver.cruise : Math.min(driver.cruise, SLOWEST));
    this.settle(car);
  }
}
