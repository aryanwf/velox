import { describe, expect, it, vi } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { loadTrack } from '../../src/core/tracks';
import type { SessionView } from '../../src/core/ui';
import { LapCounter } from '../../src/game/modes/laps';
import { race } from '../../src/game/modes/race';
import type { Mutable, Rules } from '../../src/game/modes/rules';
import { timeTrial, validGhost, type Ghost } from '../../src/game/modes/timeTrial';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import { openSession } from './openSession';

const track = loadTrack('copperyard');
const { length } = track;

/** Moves the player's car along the track by hand, at 30 m/s, to each of these places in turn. */
function shuttle(rules: Rules, places: readonly number[]) {
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  rules.start(sim, { track, seed: 1, level: 0.5 });
  rules.launch?.();
  for (let t = 0; t < 4; t += SIM_DT) rules.step(sim, SIM_DT);
  sim.held = false;
  const { player } = sim;
  for (const to of places) {
    while (player.s !== to) {
      player.prevS = player.s;
      player.s += Math.sign(to - player.s) * Math.min(30 * SIM_DT, Math.abs(to - player.s));
      sim.time += SIM_DT;
      rules.step(sim, SIM_DT);
    }
  }
  const view = {} as Mutable<SessionView>;
  rules.show(sim, view);
  return view;
}

describe('Laps', () => {
  it('takes the checkpoints in order, each once', () => {
    const counter = new LapCounter(track);
    const drive = (from: number, to: number) => {
      const seen: number[] = [];
      for (let s = from; to > from ? s <= to : s >= to; s += Math.sign(to - from)) {
        const n = counter.pass(s);
        if (n !== null) seen.push(n);
      }
      return seen;
    };
    expect(drive(-20, 5)).toEqual([0]);
    expect(drive(5, -30)).toEqual([]);
    expect(drive(-30, length + 5)).toEqual([1, 2, 3, 0]);
    expect(counter.laps).toBe(1);
    expect(drive(length + 5, length - 300)).toEqual([]);
    expect(drive(length - 300, length + 20)).toEqual([]);
    expect(counter.laps).toBe(1);
  });

  it.each([
    ['time trial', () => timeTrial({ load: () => null, store: () => {} })],
    ['race', () => race({ laps: 3, opponents: 0, traffic: 0 })],
  ])('does not count reversing over the line and driving on: %s', (_, make) => {
    const back = shuttle(make(), [5, -20, 5, -20, 40]);
    expect(back.lap!.now).toBe(1);
    expect(back.timing!.last).toBeNull();
    const full = shuttle(make(), [5, -20, length + 5, length - 30, length + 20]);
    expect(full.lap!.now).toBe(2);
    expect(full.timing!.last).toBeGreaterThan(length / 30 - 1);
  });

  it('keeps a ghost usable when its driver reversed over the line', () => {
    const kept: Ghost[] = [];
    shuttle(timeTrial({ load: () => null, store: (_, g) => void kept.push(g) }), [5, -20, length + 5]);
    expect(kept).toHaveLength(1);
    expect(validGhost(JSON.parse(JSON.stringify(kept[0])), track)).not.toBeNull();
  });

  it('drops impossible laps and races from saves, and keeps honest ones', () => {
    const points = Math.floor(length / 8) + 1;
    const ghost = (seconds: number, times: number[]) => ({ seconds, times, offsets: times.map(() => 0), headings: times.map(() => 0) });
    const honest = ghost(60, Array.from({ length: points }, (_, i) => Math.round((i / (length / 8)) * 6000)));
    // What reversing over the line used to store: the rest of the lap at one moment.
    const cheated = ghost(9.87, Array.from({ length: points }, (_, i) => Math.min(987, i * 30)));
    expect(validGhost(honest, track)).not.toBeNull();
    expect(validGhost(cheated, track)).toBeNull();
    const best = (id: string, save: object) => {
      vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(save), setItem: () => {} });
      return openSession('copperyard').session.view.events!.find((e) => e.id === id)!.best?.value ?? null;
    };
    expect(best('copperyard-trial', { bests: { 'copperyard-trial': 9.87 }, ghosts: { copperyard: cheated } })).toBeNull();
    expect(best('copperyard-trial', { bests: { 'copperyard-trial': 60 }, ghosts: { copperyard: honest } })).toBe(60);
    expect(best('copperyard-dash', { bests: { 'copperyard-dash': 12 } })).toBeNull();
    expect(best('copperyard-dash', { bests: { 'copperyard-dash': 260 } })).toBe(260);
  });
});
