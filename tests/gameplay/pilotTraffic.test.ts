import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { loadTrack } from '../../src/core/tracks';
import type { Body } from '../../src/game/contact';
import { neutral } from '../../src/game/controls';
import { DIFFICULTIES, EVENTS } from '../../src/game/events';
import { Pilot } from '../../src/game/pilot';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Two cars that want 60 m/s on an empty three-lane road, starting slowly and close together. */
function pair(first: { s: number; x: number }, second: { s: number; x: number }) {
  const cars = [first, second].map(({ s, x }) => ({ s, x, yaw: 0, speed: 14, vx: 0, halfLength: 2.3, halfWidth: 1 }) as Body);
  const pilots = cars.map((car) => {
    const pilot = new Pilot({ pace: 60, caution: 1.2, skill: 0.5 }, { lanes: () => [-4, 0, 4], speed: () => 60 });
    pilot.reset(car.s, car.x);
    return pilot;
  });
  for (let i = 0; i < 10 / SIM_DT; i++) {
    const controls = pilots.map((pilot, k) => pilot.drive(cars[k]!, cars));
    cars.forEach((car, k) => {
      const { throttle, brake, across } = controls[k]!;
      car.speed = Math.max(0, car.speed + (clamp(throttle - 0.5, -0.5, 0.5) * 10 - brake * 8) * SIM_DT);
      car.s += car.speed * SIM_DT;
      car.x += across! * SIM_DT;
    });
  }
  return cars;
}

describe('a driver with another car close by', () => {
  it('does not slow down for the one right behind it', () => {
    const [front, back] = pair({ s: 6, x: 0 }, { s: 0, x: 0 });
    expect(front!.speed).toBeGreaterThan(50);
    expect(back!.speed).toBeGreaterThan(30);
  });

  it('gets away from one that is beside it, instead of both crawling on together', () => {
    const [front, back] = pair({ s: 1, x: 0.8 }, { s: 0, x: -1.2 });
    expect(front!.speed).toBeGreaterThan(50);
    expect(back!.speed).toBeGreaterThan(30);
  });
});

/** Seconds each car spends slower than any traffic drives, once the start is over. */
function crawling(level: string, seed: number): number[] {
  const event = EVENTS.find((e) => e.id === 'boulevard-sprint')!;
  const track = loadTrack(event.trackId);
  const sim = new Simulation(seed, new EventBus(), new TrackSurface(track, () => 0));
  const rules = event.rules({ load: () => null, store: () => {} });
  rules.start(sim, { track, seed, level: DIFFICULTIES.find((d) => d.id === level)!.level });
  sim.mode = 'playing';
  sim.me.pilot.finish = null;
  rules.launch!();
  const cars = [sim.player, ...sim.rivals];
  const slow = cars.map(() => 0);
  let time = 0;
  while (time < 400 && cars.some((car) => car.s < rules.finish!)) {
    sim.step(SIM_DT, neutral(), true);
    rules.step(sim, SIM_DT);
    if (sim.held) continue;
    time += SIM_DT;
    cars.forEach((car, i) => {
      if (time > 10 && car.s < rules.finish! && car.speed < 18) slow[i]! += SIM_DT;
    });
  }
  return slow;
}

describe('Boulevard Sprint', () => {
  // Races in which a car used to be held at walking pace beside or in front of another, some for minutes.
  it.each([['relaxed', 3], ['relaxed', 4], ['steady', 4], ['steady', 6]] as const)('leaves nobody crawling through traffic: %s, seed %i', (level, seed) => {
    for (const seconds of crawling(level, seed)) expect(seconds).toBeLessThan(8);
  }, 120_000);
});
