import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { defaultPreferences } from '../../src/core/preferences';
import { loadTrack } from '../../src/core/tracks';
import type { SessionView } from '../../src/core/ui';
import { assistLevels, DEFAULT_ASSISTS, type AssistLevels } from '../../src/game/car/aids';
import { neutral } from '../../src/game/controls';
import { HYPER } from '../../src/game/car/cars';
import { fit } from '../../src/game/career/upgrades';
import { DIFFICULTIES, EVENTS } from '../../src/game/events';
import { race, type RaceFormat } from '../../src/game/modes/race';
import type { Mutable, Outcome } from '../../src/game/modes/rules';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

/** Drives a race with the autopilot at the wheel of the player's car. */
export function runRace(trackId: string, format: RaceFormat, level: number, seconds: number) {
  const track = loadTrack(trackId);
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  const rules = race(format);
  rules.start(sim, { track, seed: 1, level });
  sim.mode = 'playing';
  const view = { startsIn: null, place: null } as unknown as Mutable<SessionView>;
  const tick = () => {
    sim.step(SIM_DT, neutral(), true);
    const outcome = rules.step(sim, SIM_DT);
    rules.show(sim, view);
    return outcome;
  };
  let outcome: Outcome | null = null;
  const go = () => {
    rules.launch!();
    for (let i = 0; i < seconds / SIM_DT && !outcome; i++) outcome = tick();
    return outcome;
  };
  return { sim, rules, view, tick, go };
}

describe('Race', () => {
  it('waits on the grid, counts down, is driven to the end and classifies everybody', () => {
    const { sim, rules, view, tick, go } = runRace('lantern-mile', { laps: 1, opponents: 3, traffic: 0 }, 0.5, 140);
    expect(rules.entrants!()).toHaveLength(4);
    const { s } = sim.player;
    for (let i = 0; i < 60; i++) tick();
    expect(sim.player.s).toBe(s);
    expect(view.place).toEqual({ now: 4, of: 4 });
    const outcome = go();
    expect(outcome?.counts).toBe(true);
    expect(sim.player.s).toBeGreaterThan(loadTrack('lantern-mile').length - 1);
    expect(outcome!.standings).toHaveLength(4);
    expect(outcome!.standings!.map((e) => e.place)).toEqual([1, 2, 3, 4]);
    const times = outcome!.standings!.map((e) => e.seconds ?? Infinity);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  }, 180_000);

  it('gives a slower car a time after a long race, and none to one that has hardly moved', () => {
    const { sim, rules, tick, go } = runRace('lantern-mile', { metres: 300, opponents: 2, traffic: 0 }, 0.5, 0);
    go();
    for (let i = 0; i < 4 / SIM_DT; i++) tick();
    // As if the player had won after 400 s, with one opponent two thirds of the way and the other hardly past the start.
    const memory = rules.memory!.save() as { green: number; entries: { finished: number | null; s: number }[] };
    memory.green -= 400;
    memory.entries[0]!.finished = 400;
    memory.entries[0]!.s = 300;
    memory.entries[1]!.s = 200;
    memory.entries[2]!.s = 60;
    rules.memory!.load(memory);
    const [first, slower, stuck] = rules.stop(sim).standings!.map((e) => e.seconds);
    expect(first).toBe(400);
    expect(slower).toBeGreaterThan(520);
    expect(stuck).toBeNull();
  }, 60_000);

  it('keeps the time of a car that finishes long after the winner', () => {
    const { sim, rules, tick, go } = runRace('lantern-mile', { metres: 300, opponents: 2, traffic: 0 }, 0.5, 0);
    go();
    for (let i = 0; i < 4 / SIM_DT; i++) tick();
    // As if the start had been 200 s earlier, one opponent had won at once and the other had crawled ever since.
    const memory = rules.memory!.save() as { green: number; entries: { finished: number | null; s: number }[] };
    memory.green -= 200;
    memory.entries[1]!.finished = 20;
    memory.entries[1]!.s = 300;
    rules.memory!.load(memory);
    // Retiring now: the one who has finished has a time, those still on the road are far past the limit.
    expect(rules.stop(sim).standings!.map((e) => e.seconds)).toEqual([20, null, null]);
    let outcome: Outcome | null = null;
    for (let i = 0; i < 60 / SIM_DT && !outcome; i++) outcome = tick();
    const mine = outcome!.standings!.find((e) => e.player)!;
    expect(mine.seconds).toBeGreaterThan(200);
    expect(mine.seconds).toBe(outcome!.headline.value);
  }, 60_000);

  it('starts the player last on Steady and third on the other levels, as the menu says', () => {
    for (const { id, level, summary } of DIFFICULTIES) {
      const { sim } = runRace('lantern-mile', { laps: 1, opponents: 5, traffic: 0 }, level, 0);
      const place = 1 + sim.rivals.filter((r) => r.s > sim.player.s).length;
      expect(place).toBe(id === 'steady' ? 6 : 3);
      expect(summary).toContain(place === 3 ? 'You start third.' : 'You start last.');
      // Nobody shares a place.
      expect(new Set([sim.player.s, ...sim.rivals.map((r) => r.s)]).size).toBe(6);
    }
  });

  /** How the first opponent of the grid drives. */
  const drives = (level: number, traffic: number) => runRace('lantern-mile', { laps: 1, opponents: 3, traffic }, level, 0).sim.field[0]!.racer.pilot.style;

  it('leaves Sharp and Works drivers as they were', () => {
    const numbers = [0.8, 1].flatMap((level) => [0, 4].map((traffic) => drives(level, traffic))).map((s) => [s.pace, s.skill, s.caution, s.slips].map((v) => +v!.toFixed(4)));
    // Top speed, share of grip, room wanted and lapses, without and with traffic.
    expect(numbers).toEqual([
      [76.5, 0.6505, 0.7, 0.336], [64.312, 0.6505, 0.798, 0.336],
      [94.9, 0.7473, 0.7, 0.2], [83, 0.7473, 0.7, 0.2],
    ]);
  });

  it('gives Relaxed opponents less grip than Steady ones and less speed in traffic', () => {
    const [relaxed, steady, sharp] = [0.15, 0.5, 0.8].map((level) => drives(level, 4));
    expect(relaxed!.skill).toBeLessThan(steady!.skill - 0.05);
    expect(steady!.skill).toBeLessThan(sharp!.skill - 0.05);
    expect(relaxed!.pace).toBeLessThan(steady!.pace);
  });

  it('does not reward leaning on the walls: flat out all the way is slower than the slowest opponent', () => {
    const track = loadTrack('lantern-mile');
    const flatOut = (assists: AssistLevels) => {
      const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
      sim.reset(1, { s: 0, x: 0, speed: 20, traffic: 0 });
      sim.assists = assists;
      sim.mode = 'playing';
      while (sim.player.s < track.length && sim.time < 120) sim.step(SIM_DT, { ...neutral(), throttle: 1 }, false);
      return sim.time;
    };
    const plain = flatOut(DEFAULT_ASSISTS);
    const own = flatOut(assistLevels(defaultPreferences().assists));
    expect(plain).toBeGreaterThan(75);
    // The player's extra help is no help to somebody who rides the walls.
    expect(own).toBeGreaterThan(plain - 1);
  }, 40_000);

  it.each(['whitepine', 'boulevard'])('stops everybody after a sprint, before the road ends: %s', (id) => {
    const track = loadTrack(id);
    const { sim, tick, rules } = runRace(id, { metres: id === 'whitepine' ? Infinity : 900, opponents: 3, traffic: 0 }, 0.5, 0);
    // Only the last part of the road: everybody starts a kilometre before the finish.
    const finish = rules.finish!;
    rules.launch!();
    while (sim.held) tick();
    [sim.me, ...sim.field.map((f) => f.racer)].forEach((racer, i) => racer.place(finish - 700 - i * 14, 0, 20));
    for (let i = 0; i < 90 / SIM_DT; i++) sim.step(SIM_DT, neutral(), true);
    for (const car of [sim.player, ...sim.rivals]) {
      expect(car.s).toBeGreaterThan(finish);
      expect(Math.abs(car.speed)).toBeLessThan(1);
      if (!track.closed) expect(car.s).toBeLessThan(track.length);
    }
  }, 60_000);

  it('gets a field through the first corner of Copperyard with few hard hits', () => {
    let hard = 0;
    for (const seed of [1, 2]) {
      const track = loadTrack('copperyard');
      const bus = new EventBus();
      const sim = new Simulation(seed, bus, new TrackSurface(track, () => 0));
      const rules = race({ laps: 1, opponents: 5, traffic: 0 });
      rules.start(sim, { track, seed, level: 0.5 });
      sim.mode = 'playing';
      rules.launch!();
      bus.on('game:contact', ({ impact, x, s }) => {
        const wall = Math.min(...([-1, 1] as const).map((side) => Math.abs(x - track.edge(s, side) - side * track.runoff))) < 0.3;
        if (impact > 3.5 && !wall) hard++;
      });
      for (let i = 0; i < 28 / SIM_DT; i++) {
        sim.step(SIM_DT, neutral(), true);
        rules.step(sim, SIM_DT);
      }
    }
    // It was about nine per race before opponents left each other room at the start.
    expect(hard).toBeLessThan(10);
  }, 60_000);
});

describe('Open class', () => {
  // Ringway has the highest speeds and no traffic to hold anybody back.
  it.each(DIFFICULTIES.map((d) => [d.id, d.level] as const))('keeps the fastest field on the road to the finish: %s', (id, level) => {
    const track = loadTrack('ringway');
    const bus = new EventBus();
    const sim = new Simulation(1, bus, new TrackSurface(track, () => 0));
    sim.fit(fit(HYPER, {}));
    // The test driver may use what the car has; at its usual cruising speed it could not.
    sim.me.pilot.style.pace = 90;
    const rules = EVENTS.find((e) => e.id === 'ringway-open')!.rules({ load: () => null, store: () => {} });
    rules.start(sim, { track, seed: 1, level });
    sim.mode = 'playing';
    rules.launch!();
    let wall = 0;
    bus.on('game:contact', ({ impact, x, s, player }) => {
      if (!player && impact > 3.5 && Math.min(...([-1, 1] as const).map((side) => Math.abs(x - track.edge(s, side) - side * track.runoff))) < 0.3) wall++;
    });
    let beyond = 0;
    let outcome: Outcome | null = null;
    for (let i = 0; i < 600 / SIM_DT && !outcome; i++) {
      sim.step(SIM_DT, neutral(), true);
      outcome = rules.step(sim, SIM_DT);
      for (const { s, x } of sim.rivals) beyond = Math.max(beyond, x - track.edge(s, 1), track.edge(s, -1) - x);
    }
    expect(outcome?.counts).toBe(true);
    expect(beyond).toBe(0);
    // Seven cars over three laps: a few scrapes on the upper levels.
    expect(wall).toBeLessThan(40);
    if (id === 'relaxed') expect(outcome!.won).toBe(true);
    if (id === 'works') expect(outcome!.won).toBe(false);
  }, 300_000);
});