import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { loadTrack } from '../../src/core/tracks';
import type { SessionView } from '../../src/core/ui';
import { neutral } from '../../src/game/controls';
import { race, type RaceFormat } from '../../src/game/modes/race';
import type { Mutable, Outcome } from '../../src/game/modes/rules';
import { racingLine } from '../../src/game/racingLine';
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
    const { sim, rules, view, tick, go } = runRace('proving', { laps: 1, opponents: 3, traffic: 0 }, 0.5, 140);
    expect(rules.entrants!()).toHaveLength(4);
    const { s } = sim.player;
    for (let i = 0; i < 60; i++) tick();
    expect(sim.player.s).toBe(s);
    expect(view.place).toEqual({ now: 4, of: 4 });
    const outcome = go();
    expect(outcome?.counts).toBe(true);
    expect(sim.player.s).toBeGreaterThan(loadTrack('proving').length - 1);
    expect(outcome!.standings).toHaveLength(4);
    expect(outcome!.standings!.map((e) => e.place)).toEqual([1, 2, 3, 4]);
    const times = outcome!.standings!.map((e) => e.seconds ?? Infinity);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  }, 30_000);

  it('lets the racing line cut corners inside the road', () => {
    const track = loadTrack('proving');
    const line = racingLine(track);
    let straighter = 0;
    for (const { apex, radius } of track.corners) {
      expect(Math.abs(line.offset(apex))).toBeLessThan(track.halfWidth(apex));
      if (line.speed(apex, 9) > Math.sqrt(9 * radius)) straighter++;
    }
    expect(straighter).toBeGreaterThan(track.corners.length / 2);
  });
});
