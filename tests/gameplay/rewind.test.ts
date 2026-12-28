import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { loadTrack } from '../../src/core/tracks';
import type { SessionView } from '../../src/core/ui';
import { neutral } from '../../src/game/controls';
import { race } from '../../src/game/modes/race';
import type { Mutable, Rules } from '../../src/game/modes/rules';
import { scoreAttack } from '../../src/game/modes/scoreAttack';
import { Rewind, Snapshot } from '../../src/game/rewind';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import { openSession } from './openSession';

/** Drives, goes back a few seconds, lets go, and drives the same stretch again. */
function goBack(trackId: string, rules: Rules, before: number) {
  const track = loadTrack(trackId);
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  rules.start(sim, { track, seed: 1, level: 0.5 });
  rules.launch?.();
  sim.mode = 'playing';
  const rewind = new Rewind(sim);
  rewind.rules = rules.memory!;
  /** Everything that a player could notice, to the last digit. */
  const look = () => {
    const view = {} as Mutable<SessionView>;
    rules.show(sim, view);
    const cars = [sim.player, ...sim.rivals, ...sim.traffic].map((v) => [v.s, v.x, v.yaw, v.speed, v.roll]);
    const manners = sim.traffic.map((v) => [v.indicator, v.hazard, v.flash, v.braked]);
    return JSON.stringify([sim.time, sim.score, sim.combo, sim.crashes, cars, sim.player.wheels, sim.player.hits, sim.player.rpm, view, manners]);
  };
  const seen = new Map<number, string>();
  const drive = (seconds: number, visit: (step: number) => void) => {
    for (let i = 0; i < seconds / SIM_DT; i++) {
      rewind.record();
      visit(Math.round(sim.time / SIM_DT));
      sim.step(SIM_DT, neutral(), true);
      rules.step(sim, SIM_DT);
    }
  };
  drive(before, (step) => seen.set(step, look()));
  const late = sim.time;
  let held = 0;
  while (!rewind.step(held++ < 200)) expect(held).toBeLessThan(2000);
  const back = late - sim.time;
  let compared = 0;
  const here = Math.round(sim.time / SIM_DT);
  expect(look()).toBe(seen.get(here));
  drive(back - 0.1, (step) => {
    if (step % 30 !== 0) return;
    compared++;
    expect(look() === seen.get(step), `after ${step} steps`).toBe(true);
  });
  return { back, compared };
}

describe('Rewind', () => {
  it.each([
    ['a race', 'lantern-mile', () => race({ laps: 2, opponents: 3, traffic: 0 })],
    ['traffic', 'boulevard', () => scoreAttack()],
  ])('puts everything back as it was, and the same drive follows: %s', (_, trackId, make) => {
    const { back, compared } = goBack(trackId, make(), 14);
    expect(back).toBeGreaterThan(2);
    expect(compared).toBeGreaterThan(5);
  }, 60_000);

  it('remembers laps and still counts them', () => {
    const rules = race({ laps: 2, opponents: 1, traffic: 0 });
    const { back } = goBack('copperyard', rules, 90);
    expect(back).toBeGreaterThan(2);
  }, 60_000);

  it('is suggested after a crash, and no longer once the crash has been taken back', () => {
    const { sim, session } = openSession('copperyard');
    session.actions.enter!({ modeId: 'race', eventId: 'copperyard-dash', difficultyId: 'steady' } as Parameters<NonNullable<typeof session.actions.enter>>[0]);
    session.actions.launch!();
    const drive = (seconds: number, wanted: boolean) => {
      for (let i = 0; i < seconds / SIM_DT; i++) {
        if (session.rewinding(wanted)) continue;
        sim.step(SIM_DT, neutral(), true);
        session.step(SIM_DT);
      }
    };
    const suggested = () => session.view.session!.rewind!.suggested;
    drive(12, false);
    expect(suggested()).toBe(false);
    sim.player.damageFlash = 1;
    drive(0.1, false);
    expect(suggested()).toBe(true);
    drive(1.5, true);
    drive(0.5, false);
    expect(session.view.session!.rewind!.active).toBe(false);
    expect(suggested()).toBe(false);
  }, 60_000);

  it('takes back dents', () => {
    const track = loadTrack('boulevard');
    const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
    const rules = scoreAttack();
    rules.start(sim, { track, seed: 1, level: 0.5 });
    sim.mode = 'playing';
    const rewind = new Rewind(sim);
    rewind.rules = rules.memory!;
    for (let i = 0; i < 3 / SIM_DT; i++) {
      rewind.record();
      sim.step(SIM_DT, neutral(), true);
      if (i === Math.round(2 / SIM_DT)) sim.player.hits![1] = 0.8;
    }
    expect(sim.player.hits).toEqual([0, 0.8, 0, 0, 0, 0]);
    for (let held = 0; !rewind.step(held < 160); held++) expect(held).toBeLessThan(2000);
    expect(sim.player.hits).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('Snapshot', () => {
  it('puts back every value as it was, also of a field that was not there the time before, and of very many numbers', () => {
    const many = () => Array.from({ length: 5000 }, (_, i) => i + 0.5);
    const car: Record<string, unknown> = { s: 1.5, name: 'a', odd: [-0, NaN, null, true] };
    const root = { car, many: many() };
    new Snapshot(root);
    car.flame = 0.25;
    const kept = new Snapshot(root);
    Object.assign(car, { s: 9, name: 7, flame: 'out' });
    (car.odd as unknown[]).length = 0;
    root.many.fill(0);
    kept.restore();
    expect(root).toEqual({ car: { s: 1.5, name: 'a', odd: [-0, NaN, null, true], flame: 0.25 }, many: many() });
  });
});
