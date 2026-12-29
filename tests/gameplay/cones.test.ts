import { describe, expect, it } from 'vitest';
import { conePose, ConeKnocks, createConePose, KNOCK_FIELDS, KNOCK_SLOTS, RAIL } from '../../src/core/cones';
import { SIM_DT } from '../../src/core/config';
import { EventBus, type GameEvents } from '../../src/core/events';
import { shoulderCones, shoulderSites } from '../../src/core/motorway';
import { loadTrack } from '../../src/core/tracks';
import { HYPER } from '../../src/game/car/cars';
import { neutral } from '../../src/game/controls';
import { Recording, Replay } from '../../src/game/replay';
import { Rewind } from '../../src/game/rewind';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

const track = loadTrack('varnmoor');
const works = shoulderSites(track).find((s) => s.kind === 'works')!;
const cones = shoulderCones(track);
/** A cone of the run along the lane, past the vehicle. */
const inner = works.cones.find((c) => c.s > works.from + 53)!;
const edge = track.edge(inner.s, 1);
/** Half over the solid line: through the cones, clear of everything behind them. */
const CLIPPING = inner.x - HYPER.halfWidth - 0.05;

function drive(x = CLIPPING, s = works.from + 30, speed = 30) {
  const bus = new EventBus();
  const knocked: GameEvents['game:cone'][] = [];
  let touched = 0;
  bus.on('game:cone', (knock) => knocked.push(knock));
  bus.on('game:contact', () => touched++);
  const sim = new Simulation(1, bus, new TrackSurface(track, () => 0));
  sim.fit({ spec: HYPER, compound: 'street' });
  sim.reset(1, { s, x, speed, traffic: 0 });
  sim.mode = 'playing';
  const input = neutral();
  const step = () => {
    input.across = Math.max(-2, Math.min(2, (x - sim.player.x) * 1.5));
    input.throttle = 0.5;
    sim.step(SIM_DT, input, false);
  };
  const run = (seconds: number) => {
    for (let i = 0; i < seconds / SIM_DT; i++) step();
  };
  return { sim, bus, step, run, knocked, touches: () => touched };
}

const records = (knocks: ConeKnocks) => Array.from({ length: KNOCK_SLOTS }, (_, i) => knocks.slots[i * KNOCK_FIELDS]!).filter((id) => id > 0).length;

describe('The cones of the works', () => {
  it('go flying when a car hits them, which costs it next to nothing', () => {
    const { sim, run, knocked, touches } = drive();
    const clear = drive(track.lanes(100)[3]!);
    run(1.2);
    clear.run(1.2);
    expect(clear.knocked).toHaveLength(0);
    expect(knocked.length).toBeGreaterThan(4);
    expect(knocked.every((k) => k.player)).toBe(true);
    expect(new Set(knocked.map((k) => k.cone)).size).toBe(knocked.length);
    expect(records(sim.cones)).toBe(knocked.length);
    expect(sim.player.speed).toBeGreaterThan(clear.sim.player.speed - 2);
    expect([sim.player.damage, sim.crashes, touches()]).toEqual([0, 0, 0]);
    expect(sim.camera.shake).not.toBe(clear.sim.camera.shake);
  });

  it('leave the camera its room while the car is among them', () => {
    const { sim, run } = drive();
    run(0.5);
    const { s, x } = sim.player;
    const others = sim.obstacles.filter(({ body }) => body !== sim.dynamics);
    expect(others.length).toBeGreaterThan(0);
    for (const { body } of others) {
      expect(Math.abs(body.s - s) > body.halfLength + HYPER.halfLength || Math.abs(body.x - x) > body.halfWidth + HYPER.halfWidth).toBe(true);
    }
  });

  it('are pushed over by a car that only crawls into them', () => {
    const { sim, knocked } = drive(inner.x, inner.s - HYPER.halfLength - 0.3, 2);
    for (let i = 0; i < 120; i++) sim.step(SIM_DT, neutral(), false);
    expect(knocked.length).toBeGreaterThan(0);
  });

  it('fly ahead and away from the car, tumble, and come to rest on their side', () => {
    const { sim, run, knocked } = drive(CLIPPING, works.from + 56, 50);
    run(0.6);
    const slot = 0;
    const cone = cones[knocked[0]!.cone]!;
    const pose = (age: number) => ({ ...conePose(cone, edge, sim.cones, slot, age, createConePose()) });
    const flying = pose(0.3);
    expect(flying.s - cone.s).toBeGreaterThan(8);
    expect(flying.y).toBeGreaterThan(0.6);
    // The car came from the lane side, so it goes towards the rail.
    expect(flying.x).toBeGreaterThan(cone.x);
    const rest = pose(20);
    expect(rest.moving).toBe(false);
    expect(rest.y).toBe(0);
    expect(Math.abs(Math.cos(rest.tip))).toBeLessThan(1e-9);
    // It flies and lies across the road, its side to whoever follows.
    for (const { turn } of [flying, rest]) expect(Math.abs(Math.sin(turn))).toBeGreaterThan(0.85);
    expect(pose(30)).toEqual(rest);
    expect(pose(1e-9).s).toBeCloseTo(cone.s);
  });

  it('stop at the rail when they fly low, clear it when they fly high, and stay near it', () => {
    const knocks = new ConeKnocks();
    const rail = edge + RAIL.out;
    for (const [vy, over] of [[0.5, false], [6, true]] as const) {
      knocks.set(0, inner.id, 0, 0, 40, 9, vy);
      const rest = conePose(inner, edge, knocks, 0, 20, createConePose());
      expect(rest.x > rail).toBe(over);
      expect(rest.x).toBeLessThanOrEqual(rail + RAIL.behind);
    }
    // Towards the lanes there is nothing in the way.
    knocks.set(0, inner.id, 0, 0, 40, -7, 4);
    expect(conePose(inner, edge, knocks, 0, 20, createConePose()).x).toBeLessThan(inner.x - 4);
  });

  it('do not go through the arrow board or the works vehicle, and are not moved sideways by them at once', () => {
    const knocks = new ConeKnocks();
    const pose = createConePose();
    for (const box of inner.solid) {
      const face = box.x - box.halfWidth;
      const outside = box.x + box.halfWidth + 0.14;
      for (const cone of works.cones.filter((c) => c.s < box.s - box.halfLength)) {
        for (const vx of [-4, 1, 9]) {
          knocks.set(0, cone.id, 0, 0, 30, vx, 5);
          expect(conePose(cone, edge, knocks, 0, 1e-6, pose).x).toBeCloseTo(cone.x, 3);
          for (let age = 0; age < 6; age += 0.01) {
            const { s, x } = conePose(cone, edge, knocks, 0, age, pose);
            if (Math.abs(s - box.s) < box.halfLength && x < outside) expect(x).toBeLessThanOrEqual(Math.max(face, cone.x) + 1e-9);
          }
        }
      }
    }
    // Those on the way in would fly straight into the board.
    const board = inner.solid[0]!;
    const before = works.cones.filter((c) => c.s < board.s - board.halfLength && c.x > board.x - board.halfWidth);
    expect(before.length).toBeGreaterThan(5);
    for (const cone of before) {
      knocks.set(0, cone.id, 0, 0, 40, 0, 4);
      expect(conePose(cone, edge, knocks, 0, 20, pose).x).toBeLessThan(board.x - board.halfWidth);
    }
  });

  it('are harmless once down, and back in their places on the next lap and in a new race', () => {
    const { sim, run, knocked } = drive();
    run(1);
    const first = knocked.length;
    const { cone, lap } = knocked[0]!;
    // Another car on the same lap drives through where it stood.
    expect(sim.cones.standing(cone, lap)).toBe(false);
    expect(sim.cones.standing(cone, lap + 1)).toBe(true);
    sim.player.s = sim.player.prevS = works.from + 30;
    run(1);
    expect(knocked.length).toBeLessThan(first + 3);
    sim.player.s = sim.player.prevS = works.from + 30 + track.length;
    run(1);
    expect(knocked.length).toBeGreaterThan(first + 4);
    expect(knocked.at(-1)!.lap).toBe(1);
    sim.reset(1);
    expect(records(sim.cones)).toBe(0);
  });

  it('give way to traffic as well, which comes to no harm', () => {
    const { sim, knocked, touches } = drive(track.lanes(100)[0]!, works.from - 20, 0);
    const car = sim.street.add(0);
    car.type = 0;
    // Past the vehicle, on the cones that lead back.
    car.place(works.from + 62, inner.x, 20);
    for (let i = 0; i < 60; i++) sim.step(SIM_DT, neutral(), false);
    expect(knocked.length).toBeGreaterThan(1);
    expect(knocked.some((k) => k.player)).toBe(false);
    expect([car.damage, car.wrecked, touches()]).toEqual([0, false, 0]);
  });

  it('fly the same way for the same drive', () => {
    const one = drive();
    const two = drive();
    one.run(1.5);
    two.run(1.5);
    expect(one.knocked.length).toBeGreaterThan(4);
    expect(two.sim.cones.slots).toEqual(one.sim.cones.slots);
  });

  it('stand again after going back in time, and are shown as they were on the way', () => {
    const { sim, step } = drive();
    const rewind = new Rewind(sim);
    rewind.rules = { save: () => null, load: () => {} };
    for (let i = 0; i < 1.5 / SIM_DT; i++) {
      rewind.record();
      step();
    }
    const end = sim.time;
    expect(records(sim.cones)).toBeGreaterThan(4);
    // Backwards on the screen: the clock of the simulation stands, that of the cones runs back.
    for (let i = 0; i < 30; i++) expect(rewind.step(true)).toBe(false);
    expect(sim.time).toBe(end);
    const behind = sim.cones.back;
    expect(behind).toBeGreaterThan(0.2);
    rewind.step(true);
    expect(sim.cones.back).toBeGreaterThan(behind);
    while (rewind.step(true) === false && sim.cones.back < 1.45);
    while (!rewind.step(false));
    expect(sim.cones.back).toBe(0);
    expect(records(sim.cones)).toBe(0);
  });

  it('fall again in the replay, where they are heard again, and are as before afterwards', () => {
    const { sim, bus, step, knocked } = drive();
    const recording = new Recording(sim);
    bus.on('game:cone', (knock) => recording.knock(knock));
    recording.clear();
    for (let i = 0; i < 3 / SIM_DT; i++) {
      step();
      recording.record();
    }
    const present = sim.cones.slots.slice();
    const heard: number[] = [];
    const replay = new Replay(sim, recording, () => {}, (knock) => heard.push(knock.cone));
    replay.start();
    expect(records(sim.cones)).toBeLessThan(2);
    while (replay.now < 2.9) replay.step(SIM_DT);
    expect(heard).toEqual(knocked.map((k) => k.cone));
    expect(records(sim.cones)).toBe(knocked.length);
    // Round to the start again.
    while (replay.now > 1) replay.step(SIM_DT);
    expect(records(sim.cones)).toBeLessThan(knocked.length);
    replay.stop();
    expect(sim.cones.slots).toEqual(present);
  });
});
