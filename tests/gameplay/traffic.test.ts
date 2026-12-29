import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import { HIGHWAY_TRAFFIC_WEIGHTS, TRAFFIC_SPECS, TRAFFIC_WEIGHTS } from '../../src/core/vehicleSpecs';
import type { Body } from '../../src/game/contact';
import { CHARACTERS, driverOf, TYPE_DRIVERS, type Kind } from '../../src/game/drivers';
import { Traffic } from '../../src/game/traffic';
import type { TrafficCar } from '../../src/game/trafficCar';

/** The plain city street: three lanes, 4 m apart. */
const LANES = [-4, 0, 4];

interface Driver {
  kind: Kind;
  mate: number;
  cruise: number;
  goal: number;
  think: number;
  headway: number;
  restless: number;
  dab: number;
}

const racer = (s: number, x: number, speed: number): Body => ({ s, x, speed, yaw: 0, vx: 0, yawRate: 0, mass: 1400, inertia: 2000, halfLength: 2.3, halfWidth: 1 });

/** A road with exactly these cars on it, and the player far behind unless placed. */
function street(...cars: { kind: Kind; lane: number; s: number; speed?: number }[]) {
  const bus = new EventBus();
  const traffic = new Traffic(bus);
  traffic.reset(new Rng(1), 0, 0);
  const drivers = (traffic as unknown as { drivers: Map<TrafficCar, Driver> }).drivers;
  const placed = cars.map(({ kind, lane, s, speed }, id) => {
    const car = traffic.add(id);
    car.type = 3;
    const cruise = speed ?? CHARACTERS[kind].city[0];
    Object.assign(drivers.get(car)!, { kind, cruise, goal: lane, think: 0, headway: CHARACTERS[kind].headway[0], restless: 0, dab: 1e9 });
    car.lane = lane;
    car.place(s, LANES[lane]!, cruise);
    return car;
  });
  return { traffic, bus, cars: placed, driver: (car: TrafficCar) => drivers.get(car)! };
}

/** Drives for a while; the first racer moves at its speed, straight on. */
function drive(traffic: Traffic, seconds: number, racers: Body[], visit: (time: number) => void = () => {}) {
  for (let i = 0; i < seconds / SIM_DT; i++) {
    for (const r of racers) r.s += r.speed * SIM_DT;
    traffic.step(SIM_DT, racers);
    visit(i * SIM_DT);
  }
}

describe('drivers', () => {
  it('has a character for every vehicle on the road, in shares that add up', () => {
    TRAFFIC_SPECS.forEach((spec, type) => {
      if (!TRAFFIC_WEIGHTS[type] && !HIGHWAY_TRAFFIC_WEIGHTS[type]) return;
      const shares = TYPE_DRIVERS[spec.name]!;
      expect(shares.reduce((sum, [, share]) => sum + share, 0), spec.name).toBeCloseTo(1);
    });
    expect(driverOf('something new', 0.5)).toBe('commuter');
  });

  it('puts two of a kind on the road to race each other', () => {
    const traffic = new Traffic(new EventBus());
    traffic.reset(new Rng(3), 12, 0);
    const [a, b] = [traffic.cars[0]!, traffic.cars[1]!];
    expect([a.type, b.type].map((t) => TRAFFIC_SPECS[t]!.name)).toEqual(['coupe', 'coupe']);
    expect(Math.abs(a.s - b.s)).toBeLessThan(20);
    expect(a.lane).not.toBe(b.lane);
  });

  it('makes way for a fast car that is still far behind, with the change done before it arrives', () => {
    const { traffic, cars } = street({ kind: 'commuter', lane: 1, s: 400, speed: 26 });
    const car = cars[0]!;
    const fast = racer(50, 0, 70);
    let signalled = 0;
    let out = 0;
    drive(traffic, 8, [fast], (time) => {
      if (car.indicator && !signalled) signalled = time;
      if (Math.abs(car.x) > 2.2 && !out) out = time;
      if (Math.abs(fast.s - car.s) < 5) expect(Math.abs(car.x - fast.x)).toBeGreaterThan(3);
    });
    expect(signalled).toBeLessThan(out);
    expect(out).toBeGreaterThan(0);
    expect(car.lane).toBe(2);
  });

  it('holds its lane when the fast car is nearly there', () => {
    const { traffic, cars } = street({ kind: 'commuter', lane: 1, s: 150, speed: 26 });
    drive(traffic, 2, [racer(50, 0, 70)], () => {
      expect(cars[0]!.indicator).toBe(0);
      expect(cars[0]!.lane).toBe(1);
    });
  });

  it('never moves into the lane a fast car is coming up in', () => {
    // Stuck behind a slower car, while somebody comes up fast in the only other lane worth taking.
    for (let behind = 30; behind < 200; behind += 10) {
      const { traffic, cars } = street({ kind: 'hurried', lane: 2, s: 400, speed: 35 }, { kind: 'careful', lane: 2, s: 430 });
      const car = cars[0]!;
      const fast = racer(400 - behind, 0, 70);
      let entered: number | null = null;
      drive(traffic, 5, [fast], () => {
        if (car.lane === 1 && entered === null) entered = (car.s - fast.s) / (fast.speed - car.speed);
      });
      if (entered !== null) expect(entered < 0 || entered > 2, `${behind} m behind: ${entered}`).toBe(true);
    }
  });

  it('does not change into the last lane that is left open', () => {
    // Stuck behind a slower car. With another car alongside on its left, the right lane is the only one still open.
    const lane = (alongside: boolean) => {
      const stuck = { kind: 'hurried' as const, lane: 1, s: 400, speed: 35 };
      const slow = { kind: 'careful' as const, lane: 1, s: 430, speed: 20 };
      const { traffic, cars } = street(stuck, slow, ...(alongside ? [{ kind: 'careful' as const, lane: 0, s: 400, speed: 35 }] : []));
      drive(traffic, 3, [racer(300, 9, 0)]);
      return cars[0]!.lane;
    };
    expect(lane(false)).toBe(2);
    expect(lane(true)).toBe(1);
  });

  it('gets three abreast out of step before a fast car reaches them', () => {
    const { traffic, cars } = street(...[0, 1, 2].map((lane) => ({ kind: 'commuter' as const, lane, s: 300, speed: 25 })));
    drive(traffic, 8, [racer(100, 8, 40)]);
    const places = cars.map((car) => car.s);
    expect(Math.max(...places) - Math.min(...places)).toBeGreaterThan(17);
  });

  it('warns of a car standing on the road, then signals and goes round it', () => {
    const { traffic, cars } = street({ kind: 'commuter', lane: 1, s: 0, speed: 27 }, { kind: 'commuter', lane: 1, s: 125 });
    const [car, wreck] = [cars[0]!, cars[1]!];
    wreck.wrecked = true;
    wreck.speed = 0;
    let warned = false;
    let signalled = false;
    drive(traffic, 12, [racer(-80, -4, 0)], () => {
      warned ||= car.hazard === 1;
      signalled ||= car.indicator !== 0;
      if (Math.abs(car.x) > 0.5) expect(signalled).toBe(true);
      if (Math.abs(car.s - wreck.s) < 5) expect(Math.abs(car.x - wreck.x)).toBeGreaterThan(2);
    });
    expect(warned).toBe(true);
    expect(car.s).toBeGreaterThan(wreck.s + 20);
    expect(car.damage).toBe(0);
  });

  it('gets a whole queue past a car standing on the road, without a knock', () => {
    const { traffic, cars } = street(...[0, 1, 2, 3].map((i) => ({ kind: 'commuter' as const, lane: 1, s: 150 - i * 30, speed: 25 })));
    const standing = racer(250, 0, 0);
    const passed = new Set<TrafficCar>();
    drive(traffic, 12, [standing], () => {
      traffic.contacts();
      for (const car of cars) {
        if (car.s > standing.s + 10) passed.add(car);
        expect(car.damage).toBe(0);
      }
    });
    expect(passed.size).toBe(cars.length);
  });

  it('passes a dab of the brakes back through a queue, one car after the other', () => {
    const { traffic, cars, driver } = street(...[0, 1, 2].map((i) => ({ kind: 'drifter' as const, lane: 1, s: 200 - i * 40, speed: 24 })));
    driver(cars[0]!).dab = 0.5;
    const lit = [0, 0, 0];
    drive(traffic, 3, [racer(20, -4, 24)], (time) => cars.forEach((car, i) => (lit[i] ||= car.braked > 0 ? time + 1 : 0)));
    expect(lit[0]).toBeGreaterThan(0);
    expect(lit[1]).toBeGreaterThan(lit[0]!);
    expect(lit[2]).toBeGreaterThan(lit[1]!);
  });

  it('lets a drifter wander without crossing the lines', () => {
    const { traffic, cars } = street({ kind: 'drifter', lane: 1, s: 100 });
    const car = cars[0]!;
    let widest = 0;
    drive(traffic, 30, [racer(0, -4, 24)], () => (widest = Math.max(widest, Math.abs(car.x))));
    expect(widest).toBeGreaterThan(0.4);
    expect(widest + car.halfWidth).toBeLessThan(2);
  });

  it('flashes its headlights at somebody who squeezes in just ahead', () => {
    const { traffic, cars } = street({ kind: 'commuter', lane: 1, s: 100, speed: 27 });
    const car = cars[0]!;
    const player = { ...racer(108, 1.4, 27), vx: -3 };
    drive(traffic, 0.1, [player]);
    expect(car.flash).toBeGreaterThan(0);
    drive(traffic, 2, [{ ...racer(40, -4, 27) }]);
    expect(car.flash).toBe(0);
  });

  it('sees every car where it is now, one just brought back or wrecked included', () => {
    const traffic = new Traffic(new EventBus(), loadTrack('varnmoor'));
    traffic.reset(new Rng(9), 40, 0);
    const player = racer(0, 1.8, 55);
    type Look = { gap: number; speed: number; braked: number };
    type Nearest = (out: Look, car: TrafficCar, x: number, direction: 1 | -1, racers: Body[], margin?: number) => Look;
    const spied = traffic as unknown as { nearest: Nearest };
    const nearest = spied.nearest.bind(traffic);
    let looks = 0;
    let wrong = 0;
    spied.nearest = (out, car, x, direction, racers, margin = 0.25) => {
      // The long way: ask every car.
      const want: Look = { gap: 300, speed: Infinity, braked: 0 };
      for (const o of [...traffic.cars, ...racers]) {
        const ds = (o.s - car.s) * direction;
        if (o === car || ds < 0 || Math.abs(o.x - x) > o.halfWidth + car.halfWidth + margin) continue;
        const free = ds - o.halfLength - car.halfLength - Math.abs(Math.sin(o.yaw)) * (o.halfLength - o.halfWidth) * 0.3;
        if (free < want.gap) Object.assign(want, { gap: free, speed: o.speed, braked: 'braked' in o ? o.braked : 0 });
      }
      const got = nearest(out, car, x, direction, racers, margin);
      looks++;
      if (got.gap !== want.gap || got.speed !== want.speed || got.braked !== want.braked) wrong++;
      return got;
    };
    let brought = 0;
    const was = traffic.cars.map((car) => car.s);
    drive(traffic, 90, [player], (time) => {
      // A crash now and then, and a player who stops and sets off again.
      if (Math.round(time * 120) % 1200 === 600) traffic.cars[Math.floor(time) % 40]!.hurt(30);
      player.speed = time % 40 < 25 ? 55 : 0;
      // And is suddenly further on, so that much traffic is brought back at once, close to each other.
      if (Math.round(time * 120) % 600 === 300) player.s += 300;
      traffic.contacts();
      traffic.cars.forEach((car, i) => {
        if (Math.abs(car.s - was[i]!) > 30) brought++;
        was[i] = car.s;
      });
    });
    expect(looks).toBeGreaterThan(10_000);
    expect(brought).toBeGreaterThan(30);
    expect(wrong).toBe(0);
  });

  it('comes in groups with open road between, never in sight of the player', () => {
    const track = loadTrack('varnmoor');
    const traffic = new Traffic(new EventBus(), track);
    traffic.reset(new Rng(5), 30, 0);
    const player = racer(0, 0, 55);
    const was = traffic.cars.map((car) => car.s);
    const gaps: number[] = [];
    let before = 0;
    drive(traffic, 120, [player], () => {
      traffic.cars.forEach((car, i) => {
        if (Math.abs(car.s - was[i]!) > 30) {
          if (car.s > player.s) {
            // The second of the pair is put a little behind the first.
            expect(car.s - player.s).toBeGreaterThan(traffic.flow.spawn - 10);
            if (before) gaps.push(Math.abs(car.s - before));
            before = car.s;
          }
        }
        was[i] = car.s;
      });
    });
    expect(gaps.length).toBeGreaterThan(30);
    expect(gaps.filter((g) => g < 60).length).toBeGreaterThan(gaps.length / 5);
    expect(gaps.filter((g) => g > 100).length).toBeGreaterThan(gaps.length / 20);
  });
});
