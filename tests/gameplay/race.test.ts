import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { loadTrack } from '../../src/core/tracks';
import type { SessionView } from '../../src/core/ui';
import { neutral } from '../../src/game/controls';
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
  }, 30_000);

  it('does not reward leaning on the walls: flat out all the way is slower than the slowest opponent', () => {
    const track = loadTrack('lantern-mile');
    const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
    sim.reset(1, { s: 0, x: 0, speed: 20, traffic: 0 });
    sim.mode = 'playing';
    while (sim.player.s < track.length && sim.time < 120) sim.step(SIM_DT, { ...neutral(), throttle: 1 }, false);
    expect(sim.time).toBeGreaterThan(75);
  }, 20_000);

});
