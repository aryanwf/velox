import type { EventBus } from '../core/events';
import type { Rng } from '../core/rng';
import type { Track } from '../core/track';
import { HIGHWAY_TRAFFIC_WEIGHTS, TRAFFIC_SPECS, TRAFFIC_WEIGHTS } from '../core/vehicleSpecs';
import { collide, collideOn, hitBarriers, type Body, type Contact } from './contact';
import { lanesOf, type Lanes } from './lanes';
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
/** Cars closer than this along the road count as side by side when checking that a lane stays open. */
const ABREAST = 17;
/** A racer needs this much road free of the other two lanes to get from one gap to the next at speed. */
const LINE = 34;
/** How far ahead of a racer the road is kept passable. */
const CLEAR_AHEAD = 260;
const SIGNAL_TIME = 1.1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** What a driver is like. Follows from the car type and its variant, so a recycled car has its own character. */
interface Driver {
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
}

/** The free road to the nearest thing, and its speed. */
interface Gap {
  gap: number;
  speed: number;
}

const gapScratch = (): Gap => ({ gap: 0, speed: 0 });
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

/** Ground traffic: every car holds its own speed, keeps its distance, signals, changes lanes and avoids wrecks. */
export class Traffic {
  readonly cars: TrafficCar[] = [];
  private readonly drivers = new Map<TrafficCar, Driver>();
  private rng!: Rng;
  private clock = 0;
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
    this.clock = 0;
    // Nothing to hit in the first seconds.
    for (let id = 0; id < count; id++) this.spawn(this.add(id), s + 110 + (id / count) * (this.flow.spawn - 40));
  }

  add(id: number): TrafficCar {
    const car = new TrafficCar(id);
    this.cars.push(car);
    this.drivers.set(car, { cruise: 25, headway: 1, restless: 0.5, think: 0, signal: 0, goal: 1, startled: 0, hurry: 0, accel: 0 });
    return car;
  }

  remember(): void {
    for (const car of this.cars) car.remember();
  }

  /** `racers` are the cars driven by the player, first, and by opponents. */
  step(dt: number, racers: readonly Body[]): void {
    const player = racers[0]!;
    if (this.clock++ % 30 === 0) this.makeRoom(racers);
    for (const car of this.cars) {
      const ahead = car.s - player.s;
      const cleared = car.wrecked && car.stopped > 8 && ahead < -20;
      if (cleared || ahead < -LOST_BEHIND || ahead > this.flow.lost) this.recycle(car, player);
      car.remember();
      const driver = this.drivers.get(car)!;
      driver.startled = Math.max(0, driver.startled - dt);
      if (car.wrecked) {
        car.step(dt, 0, car.x, this.track);
        continue;
      }
      const lanes = this.lanes(car.s);
      // Whoever is still in a lane when it ends has to squeeze over.
      if (car.lane >= lanes.length) car.lane = driver.goal = lanes.length - 1;
      if (driver.goal >= lanes.length) driver.goal = car.lane;
      this.steer(dt, car, driver, racers);
      // Drivers judge distances 30 times a second, in turn.
      if ((this.clock + car.id) % 4 === 0) driver.accel = this.pedals(car, driver, racers);
      const flinch = driver.startled > 0 ? 1 : 0;
      car.step(dt, driver.accel - flinch * 2.5, lanes[car.lane]! + car.offset, this.track);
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
    const away = Math.sign(car.x - fromX) || 1;
    const lanes = this.lanes(car.s);
    car.offset = clamp(car.x - lanes[car.lane]! + away * 0.6, -0.9, 0.9);
  }

  /** Nearest thing ahead or behind that overlaps a strip of road, with the free gap to it. */
  /** One loop without a call inside it: each call that is not inlined would make new numbers, for every car looked at. */
  private nearest(out: Gap, car: TrafficCar, x: number, direction: 1 | -1, racers: readonly Body[], margin = 0.25): Gap {
    const { cars } = this;
    let gap = 300;
    let speed = Infinity;
    for (let i = 0; i < cars.length + racers.length; i++) {
      const o: Body = i < cars.length ? cars[i]! : racers[i - cars.length]!;
      if (o === car) continue;
      const ds = (o.s - car.s) * direction;
      if (ds < 0 || Math.abs(o.x - x) > o.halfWidth + car.halfWidth + margin) continue;
      const turned = Math.abs(Math.sin(o.yaw)) * (o.halfLength - o.halfWidth);
      const free = ds - o.halfLength - car.halfLength - turned * 0.3;
      if (free < gap) {
        gap = free;
        speed = o.speed;
      }
    }
    out.gap = gap;
    out.speed = speed;
    return out;
  }

  /** Intelligent Driver Model, with the free road and the car ahead taken separately: a smooth acceleration that settles at the cruising speed or at a safe distance. */
  private pedals(car: TrafficCar, driver: Driver, racers: readonly Body[]): number {
    let cruise = Math.min(driver.cruise + driver.hurry, this.bends(car.s));
    const behind = this.nearest(BEHIND, car, car.x, -1, racers);
    // When cars side by side fill the road, the slow one falls back and the fast one pulls away, so it always opens up.
    // With someone on the bumper and nowhere to go, most people drive a little faster.
    const rank = this.rankInWall(car, driver.cruise);
    if (rank !== 0) cruise += rank * 6;
    else if (this.paired(car)) cruise -= 2.5;
    else if (behind.gap < 14 && behind.speed < 200 && behind.speed > car.speed - 3) cruise += 4;
    const free = 1 - (Math.max(0, car.speed) / cruise) ** 4;
    let accel = 2.2 * free;
    const follow = (gap: number, speed: number) => {
      const closing = car.speed - speed;
      const wanted = 3 + Math.max(0, car.speed * driver.headway + (car.speed * closing) / (2 * Math.sqrt(2.2 * 4)));
      accel = Math.min(accel, 2.2 * (1 - (wanted / Math.max(0.5, gap)) ** 2));
    };
    const lead = this.nearest(LEAD, car, car.x, 1, racers);
    if (lead.gap < 150) follow(lead.gap, lead.speed);
    if (driver.goal !== car.lane) {
      const lanes = this.lanes(car.s);
      const there = this.nearest(THERE, car, lanes[driver.goal]!, 1, racers);
      if (there.gap < 60) follow(there.gap + 4, there.speed);
    }
    return clamp(accel, -8.5, 2.5);
  }

  /** Decides on lane changes: look, signal, look again, go. */
  private steer(dt: number, car: TrafficCar, driver: Driver, racers: readonly Body[]): void {
    const lanes = this.lanes(car.s);
    const settled = Math.abs(car.x - lanes[car.lane]!) < 0.5;
    if (settled && driver.startled === 0) car.offset *= Math.exp(-dt * 1.5);
    if (driver.goal !== car.lane) {
      driver.signal -= dt;
      if (driver.signal > 0) return;
      if (this.safe(car, driver.goal, racers, 1)) car.lane = driver.goal;
      else driver.goal = car.lane;
      return;
    }
    if (!settled) return;
    car.indicator = 0;
    driver.think -= dt;
    if (driver.think > 0 || driver.hurry !== 0) return;
    driver.think = this.rng.range(0.4, 1.1);

    const lead = this.nearest(LEAD, car, car.x, 1, racers);
    const behind = this.nearest(BEHIND, car, car.x, -1, racers);
    const blocked = lead.gap < 90 && lead.speed < 4;
    const slowed = lead.gap < 45 && lead.speed < driver.cruise - 1.5;
    const pressed = behind.gap < 18 && behind.speed > car.speed - 1 && behind.speed < 200;
    const whim = this.rng.chance(0.03 * driver.restless);
    // The lane ends ahead: move over in good time.
    if (car.lane >= this.lanes(car.s + 160).length && this.safe(car, car.lane - 1, racers, 1)) return this.signal(car, driver, car.lane - 1, 0.8);
    // On a wide road, keep right unless overtaking.
    if (lanes.length > 3 && !slowed && !blocked && car.lane + 1 < lanes.length && driver.cruise < this.laneSpeed(car.lane, lanes.length) - 3) {
      if (this.nearest(THERE, car, lanes[car.lane + 1]!, 1, racers).gap > 70 && this.safe(car, car.lane + 1, racers, 2)) return this.signal(car, driver, car.lane + 1, SIGNAL_TIME);
    }
    if (!blocked && !whim && !(slowed && this.rng.chance(0.3 + 0.6 * driver.restless)) && !(pressed && this.rng.chance(0.55))) return;

    let best = car.lane;
    let room = lead.gap + (blocked ? 0 : 12);
    for (let lane = car.lane - 1; lane <= car.lane + 1; lane += 2) {
      if (lane < 0 || lane >= lanes.length || ((car.mass > 5000 || car.halfLength > LONG / 2) && lanes.length > 3 && lane < lanes.length - 2) || !this.safe(car, lane, racers, 1.6)) continue;
      const there = this.nearest(THERE, car, lanes[lane]!, 1, racers);
      const free = there.gap + (whim || pressed ? 25 : 0);
      if (free > room) {
        room = free;
        best = lane;
      }
    }
    if (best === car.lane) return;
    this.signal(car, driver, best, blocked ? 0.35 : SIGNAL_TIME);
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

  /** Room in a lane for a change, also for someone coming up fast from behind. */
  private safe(car: TrafficCar, lane: number, racers: readonly Body[], caution: number): boolean {
    const x = this.lanes(car.s)[lane]!;
    const front = this.nearest(SAFE_FRONT, car, x, 1, racers, 0.4);
    const back = this.nearest(SAFE_BACK, car, x, -1, racers, 0.4);
    if (front.gap < 5 * caution + Math.max(0, car.speed - front.speed) * 1.5) return false;
    if (back.gap < 5 * caution + (Number.isFinite(back.speed) ? Math.max(0, back.speed - car.speed) * 1.7 : 0)) return false;
    return !this.closesRoad(car, lane);
  }

  /** Driving beside another car, slightly behind it: the one who drops back, so that a gap opens. */
  private paired(car: TrafficCar): boolean {
    for (const o of this.cars) {
      if (o !== car && (o.s > car.s || (o.s === car.s && o.id > car.id)) && o.s - car.s < 9 && Math.abs(o.x - car.x) < 5.5 && Math.abs(o.x - car.x) > 2) return true;
    }
    return false;
  }

  /** -1 for the slowest and 1 for the fastest driver of a group that fills all lanes; 0 for everyone else. */
  private rankInWall(car: TrafficCar, cruise: number): -1 | 0 | 1 {
    const lanes = this.lanes(car.s);
    let taken = 1 << car.lane;
    let slower = 0;
    let faster = 0;
    for (const o of this.cars) {
      if (o === car || Math.abs(o.s - car.s) > ABREAST) continue;
      taken |= 1 << o.lane;
      const other = o.wrecked ? 0 : this.drivers.get(o)!.cruise;
      if (other < cruise) slower++;
      else faster++;
    }
    if (taken !== (1 << lanes.length) - 1) return 0;
    return faster === 0 ? 1 : slower === 0 ? -1 : 0;
  }

  /** Whether this car in that lane would leave no line past the cars around it. */
  private closesRoad(car: TrafficCar, lane: number): boolean {
    const lanes = this.lanes(car.s);
    let taken = 1 << lane;
    for (const o of this.cars) {
      if (o === car || Math.abs(o.s - car.s) > LINE) continue;
      for (let i = 0; i < lanes.length; i++) if (Math.abs(o.x - lanes[i]!) < o.halfWidth + 1.3) taken |= 1 << i;
      taken |= 1 << this.drivers.get(o)!.goal;
    }
    return taken === (1 << lanes.length) - 1;
  }

  private recycle(car: TrafficCar, player: Body): void {
    // Past a slow or standing player, traffic arrives from behind; otherwise it comes out of the haze.
    if (player.speed < 18) {
      this.spawn(car, player.s - LOST_BEHIND + 5, -1);
      if (car.s > player.s - LOST_BEHIND) return;
    }
    this.spawn(car, player.s + this.flow.spawn);
  }

  private spawn(car: TrafficCar, around: number, direction: 1 | -1 = 1): void {
    const { rng } = this;
    const weights = this.track?.map === 'highway' ? HIGHWAY_TRAFFIC_WEIGHTS : TRAFFIC_WEIGHTS;
    let roll = rng.range(0, weights.reduce((a, b) => a + b, 0));
    car.type = Math.max(0, weights.findIndex((w) => (roll -= w) < 0));
    car.variant = rng.next();
    const { mass, length } = TRAFFIC_SPECS[car.type]!;
    const heavy = mass > 5000 || length > LONG;
    let s = around + rng.range(0, direction > 0 ? 40 : 4);
    const lanes = this.lanes(s);
    const wide = lanes.length > 3;
    const last = lanes.length - 1;
    if (wide) car.lane = heavy ? last - rng.int(2) : rng.int(lanes.length);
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
    if (shuts(car.lane)) car.lane = Math.max(0, lanes.findIndex((_, lane) => !shuts(lane)));
    const driver = this.drivers.get(car)!;
    if (wide) driver.cruise = heavy ? 22 + car.variant * 2.5 : this.laneSpeed(car.lane, lanes.length) - 1.5 + car.variant * 4;
    else driver.cruise = heavy ? 21 + car.variant * 3 : 22.5 + car.variant * 10;
    driver.headway = heavy ? 1.5 : rng.range(0.7, 1.4);
    driver.restless = heavy ? 0.1 : rng.next();
    driver.think = rng.range(0, 1);
    driver.goal = car.lane;
    driver.signal = driver.startled = driver.hurry = driver.accel = 0;
    car.lane = Math.min(car.lane, this.lanes(s).length - 1);
    driver.goal = car.lane;
    car.place(s, this.lanes(s)[car.lane]!, driver.cruise);
  }
}
