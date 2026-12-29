import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { loadTrack } from '../../src/core/tracks';
import type { SessionView } from '../../src/core/ui';
import { neutral, type Controls } from '../../src/game/controls';
import { pursuit } from '../../src/game/modes/pursuit';
import type { Mutable, Outcome, Rules } from '../../src/game/modes/rules';
import { scoreAttack } from '../../src/game/modes/scoreAttack';
import { speedTrap } from '../../src/game/modes/speedTrap';
import { timeTrial, validGhost, type Ghost } from '../../src/game/modes/timeTrial';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

/** Plays a mode until it ends by itself. Without `input` the autopilot drives. */
export function play(trackId: string, rules: Rules, seconds: number, input?: (sim: Simulation) => Partial<Controls>, seed = 1) {
  const track = loadTrack(trackId);
  const sim = new Simulation(seed, new EventBus(), new TrackSurface(track, () => 0));
  rules.start(sim, { track, seed, level: 0.5 });
  sim.mode = 'playing';
  const view = {} as Mutable<SessionView>;
  let outcome: Outcome | null = null;
  let most = { heat: 0, rivals: 0, bust: 0 };
  for (let i = 0; i < seconds / SIM_DT && !outcome; i++) {
    sim.step(SIM_DT, { ...neutral(), ...input?.(sim) }, input === undefined);
    outcome = rules.step(sim, SIM_DT);
    rules.show(sim, view);
    most = { heat: Math.max(most.heat, view.heat ?? 0), rivals: Math.max(most.rivals, sim.rivals.length), bust: Math.max(most.bust, view.bust ?? 0) };
  }
  return { sim, view, outcome, most };
}

describe('Pursuit by level', () => {
  it('sends fewer and slower cars on the easiest level', () => {
    const chase = (level: number) => {
      const track = loadTrack('boulevard');
      const sim = new Simulation(3, new EventBus(), new TrackSurface(track, () => 0));
      const rules = pursuit();
      rules.start(sim, { track, seed: 3, level });
      sim.mode = 'playing';
      const view = {} as Mutable<SessionView>;
      let most = 0;
      let pace = 0;
      let heat = 0;
      for (let i = 0; i < 65 / SIM_DT; i++) {
        sim.step(SIM_DT, neutral(), true);
        // The run goes on here even if it would be over.
        rules.step(sim, SIM_DT);
        rules.show(sim, view);
        most = Math.max(most, sim.field.length);
        heat = Math.max(heat, view.heat!);
        pace = Math.max(pace, ...sim.field.map(({ racer }) => racer.pilot.style.pace));
      }
      return { most, pace, heat };
    };
    const [easy, hard] = [chase(0.15), chase(1)];
    expect(easy.heat).toBeLessThan(hard.heat);
    expect(easy.most).toBeLessThan(hard.most);
    expect(easy.pace).toBeLessThan(hard.pace - 15);
  }, 180_000);
});

describe('Time trial', () => {
  it('times three flying laps, keeps the best as a ghost and compares with it next time', () => {
    const track = loadTrack('copperyard');
    let kept: Ghost | null = null;
    const ghosts = { load: () => validGhost(JSON.parse(JSON.stringify(kept)), track), store: (_: string, g: Ghost) => void (kept = g) };
    const first = play('copperyard', timeTrial(ghosts), 330);
    expect(first.outcome?.counts).toBe(true);
    expect(first.outcome!.headline.value).toBeCloseTo(kept!.seconds, 5);
    const again = play('copperyard', timeTrial(ghosts), 60);
    expect(again.sim.rivals).toHaveLength(1);
    expect(again.view.delta).not.toBeNull();
    // The same driver on the same track is where the ghost is, give or take.
    expect(Math.abs(again.sim.rivals[0]!.s - again.sim.player.s)).toBeLessThan(60);
  }, 60_000);

  it('refuses a ghost of another track or a damaged one', () => {
    expect(validGhost({ seconds: 50, times: [1], offsets: [0], headings: [0] }, loadTrack('copperyard'))).toBeNull();
    expect(validGhost('nonsense', loadTrack('copperyard'))).toBeNull();
  });
});

describe('Score attack', () => {
  it('runs down, and ends with the score', () => {
    const { sim, outcome } = play('boulevard', scoreAttack(), 200);
    expect(outcome?.title).toBe('Time is up');
    expect(sim.time).toBeGreaterThan(89);
    expect(outcome!.headline.value).toBeGreaterThan(1000);
  }, 60_000);
});

describe('Speed cameras', () => {
  it('ends after five cameras with the average', () => {
    const { outcome } = play('boulevard', speedTrap(), 400);
    expect(outcome?.figures).toHaveLength(5);
    expect(outcome!.headline.value).toBeGreaterThan(20);
  }, 60_000);
});

describe('Pursuit', () => {
  it('arrests a driver who stops', () => {
    const { outcome, most } = play('boulevard', pursuit(), 120, (sim) => (sim.time < 12 ? { throttle: 0.6 } : { brake: sim.player.speed > 0.3 ? 1 : 0 }));
    expect(outcome?.title).toBe('Busted');
    expect(most.bust).toBe(1);
  }, 60_000);

  it('can be escaped on an open road by driving faster', () => {
    const { outcome } = play('boulevard', pursuit(), 80, (sim) => {
      sim.street.cars.length = 0;
      return { throttle: 1 };
    });
    expect(outcome?.title).toBe('Escaped');
    expect(outcome?.won).toBe(true);
  }, 60_000);

  it('sends more cars with time, and stays on a driver who only keeps going', () => {
    // Whether this driver is lost on the way depends on the traffic he meets: about one run in three ends early.
    const { most, outcome } = play('boulevard', pursuit(), 75, undefined, 2);
    expect(most.heat).toBeGreaterThanOrEqual(3);
    expect(most.rivals).toBeGreaterThanOrEqual(2);
    expect(outcome?.title).not.toBe('You gave up');
  }, 60_000);
});

describe('A patrol car beside a stopped driver', () => {
  /** A chase at `level` in which the car is stood on the spot after a few seconds, facing `yaw`, and left alone. */
  const stand = (level: number, yaw: number) => {
    const track = loadTrack('boulevard');
    const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
    const rules = pursuit();
    rules.start(sim, { track, seed: 1, level });
    sim.mode = 'playing';
    let stood = false;
    let beside: number | null = null;
    let fastest = 0;
    let outcome: Outcome | null = null;
    for (let i = 0; i < 90 / SIM_DT && !outcome; i++) {
      if (sim.time > 8 && !stood) {
        sim.me.place(sim.player.s, sim.player.x, 0);
        sim.player.yaw = yaw;
        stood = true;
      }
      sim.step(SIM_DT, neutral(), !stood);
      outcome = rules.step(sim, SIM_DT);
      if (beside === null && stood && sim.rivals.some((r) => Math.hypot(r.s - sim.player.s, r.x - sim.player.x) < 12)) beside = sim.time;
      if (beside !== null) fastest = Math.max(fastest, Math.abs(sim.player.speed));
    }
    return { sim, outcome, beside: beside!, fastest };
  };

  it.each([['the right way', 0], ['backwards', Math.PI]])('holds a stopped car that faces %s instead of pushing it along', (_, yaw) => {
    const { outcome, fastest } = stand(1, yaw);
    expect(outcome?.title).toBe('Busted');
    expect(fastest).toBeLessThan(9);
  }, 60_000);

  it('takes its time about an arrest on the easier levels, and makes none at the start of a chase', () => {
    const works = stand(1, 0);
    const steady = stand(0.5, 0);
    const relaxed = stand(0.15, 0);
    for (const run of [works, steady, relaxed]) expect(run.outcome?.title).toBe('Busted');
    expect(works.sim.time - works.beside).toBeLessThan(5);
    expect(steady.sim.time - steady.beside).toBeGreaterThan(4);
    expect(steady.sim.time).toBeGreaterThan(20);
    expect(relaxed.sim.time - relaxed.beside).toBeGreaterThan(5.5);
    expect(relaxed.sim.time).toBeGreaterThan(32);
  }, 60_000);
});
