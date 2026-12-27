import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { loadTrack } from '../../src/core/tracks';
import type { SessionView } from '../../src/core/ui';
import { DEFAULT_ASSISTS } from '../../src/game/car/aids';
import { CARS } from '../../src/game/car/cars';
import { neutral, type Controls } from '../../src/game/controls';
import { EVENTS } from '../../src/game/events';
import { BANK_SECONDS, drift, type DriftFormat } from '../../src/game/modes/drift';
import type { Mutable, Outcome } from '../../src/game/modes/rules';
import { parseSave } from '../../src/game/save';
import { Simulation } from '../../src/game/simulation';
import { pad, TrackSurface } from '../../src/game/surface';
import { openSession } from './openSession';

/** A slide of so many radians at so many m/s, this far right of the middle. */
interface Pose {
  angle?: number;
  speed?: number;
  x?: number;
  /** Metres of road per second; by default as fast as the car goes. */
  along?: number;
}

/** Puts the car where the test wants it, without any physics, and lets the rules look. */
function puppet(format: DriftFormat = { laps: 2 }, trackId = 'copperyard') {
  const track = loadTrack(trackId);
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  const rules = drift(format);
  rules.start(sim, { track, seed: 1, level: 0.5 });
  const view = {} as Mutable<SessionView>;
  let outcome: Outcome | null = null;
  const hold = (seconds: number, { angle = 0, speed = 22, x = 0, along = speed }: Pose = {}) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
      Object.assign(sim.player, { yaw: angle, speed, x, s: sim.player.s + along * SIM_DT });
      sim.dynamics.vx = 0;
      outcome = rules.step(sim, SIM_DT) ?? outcome;
    }
    rules.show(sim, view);
    return view.drift!;
  };
  const clean = () => hold(BANK_SECONDS + 0.1);
  return { sim, rules, view, hold, clean, track, outcome: () => outcome };
}

const banked = (pose: Pose, seconds = 2) => {
  const run = puppet();
  run.hold(seconds, pose);
  run.clean();
  return run.sim.score;
};

describe('Drift points', () => {
  it('grow with the angle, the speed and the closeness of a wall', () => {
    const base = banked({ angle: 0.4 });
    expect(base).toBeGreaterThan(100);
    expect(banked({ angle: 0.65 })).toBeGreaterThan(base * 1.3);
    expect(banked({ angle: 0.4, speed: 30, along: 22 })).toBeGreaterThan(base * 1.2);
    // The barrier of the city stands 6.95 m from the middle.
    expect(banked({ angle: 0.4, x: 4 })).toBeGreaterThan(base * 1.3);
    expect(banked({ angle: -0.4, x: -4 })).toBeGreaterThan(base * 1.3);
  });

  it('count for more on a car whose tyres hold far more, but not on snow', () => {
    const slide = (model: string, trackId: string) => {
      const run = puppet({}, trackId);
      run.sim.fit({ spec: CARS.find((c) => c.model === model)!.spec, compound: 'street' });
      run.rules.start(run.sim, { track: run.track, seed: 1, level: 0.5 });
      return run.hold(1, { angle: 0.4 }).points;
    };
    expect(slide('hyper', 'copperyard') / slide('h7', 'copperyard')).toBeCloseTo(1.9, 1);
    expect(slide('hatch', 'copperyard')).toBeCloseTo(slide('h7', 'copperyard'), 5);
    expect(slide('hyper', 'whitepine')).toBeCloseTo(slide('h7', 'whitepine'), 5);
  });

  it('say on the results when the car is paid more for its grip', () => {
    const figures = (model: string) => {
      const run = puppet();
      run.sim.fit({ spec: CARS.find((c) => c.model === model)!.spec, compound: 'street' });
      run.rules.start(run.sim, { track: run.track, seed: 1, level: 0.5 });
      return run.rules.stop(run.sim).figures;
    };
    expect(figures('hyper').find((f) => f.label === 'Grippy car bonus')?.value).toBeCloseTo(0.9, 1);
    expect(figures('h7').map((f) => f.label)).not.toContain('Grippy car bonus');
  });

  it('are banked by clean driving, not before', () => {
    const run = puppet();
    expect(run.hold(1, { angle: 0.4 }).points).toBeGreaterThan(50);
    expect(run.sim.score).toBe(0);
    expect(run.hold(BANK_SECONDS - 0.2).banked).toBe(0);
    const after = run.hold(0.4);
    expect(after.banked).toBe(1);
    expect(after.points).toBe(0);
    expect(run.sim.score).toBe(after.last);
  });

  it('are multiplied when slides are linked, up to four times', () => {
    const run = puppet();
    const slides = (n: number) => {
      for (let i = 0; i < n; i++) run.hold(0.8, { angle: i % 2 ? -0.4 : 0.4 });
      return run.hold(0.01, { angle: 0 });
    };
    expect(slides(3).times).toBe(3);
    expect(slides(4).times).toBe(4);
    const open = run.view.drift!.points;
    run.clean();
    expect(run.sim.score).toBe(Math.round(open * 4));
  });

  it('do not multiply for a twitch of the wheel', () => {
    const run = puppet();
    for (let i = 0; i < 6; i++) run.hold(0.2, { angle: i % 2 ? -0.3 : 0.3 });
    expect(run.view.drift!.times).toBe(1);
  });
});

describe('A combo is lost', () => {
  const lost = (spoil: (run: ReturnType<typeof puppet>) => void) => {
    const run = puppet();
    run.hold(1, { angle: 0.4 });
    spoil(run);
    run.clean();
    expect(run.view.drift!.lost).toBe(1);
    expect(run.view.drift!.banked).toBe(0);
    expect(run.sim.score).toBe(0);
  };

  it('by a crash', () => lost((run) => (run.sim.crashes++, run.hold(0.1, { angle: 0.4 }))));
  it('by touching a wall, however gently', () =>
    lost((run) => {
      const { halfLength, halfWidth } = run.sim.dynamics;
      run.hold(0.1, { angle: 0.4, x: 6.95 - halfLength * Math.sin(0.4) - halfWidth * Math.cos(0.4) });
    }));
  it('by spinning', () => lost((run) => run.hold(0.1, { angle: 1.5 })));
  it('by facing back down the road', () => lost((run) => run.hold(0.1, { angle: 2.5 })));
  it('by resetting the car', () => lost((run) => (run.sim.me.resets++, run.hold(0.1))));

  it('and a slide in progress earns again only after the car has run straight', () => {
    const run = puppet();
    run.hold(1, { angle: 0.4 });
    run.hold(0.1, { angle: 1.5 });
    expect(run.hold(1, { angle: 0.6 }).points).toBe(0);
    run.hold(0.1);
    expect(run.hold(1, { angle: 0.4 }).points).toBeGreaterThan(50);
  });
});

describe('What earns nothing', () => {
  const nothing = (pose: (i: number) => Pose) => {
    const run = puppet();
    for (let i = 0; i < 100; i++) run.hold(0.1, pose(i));
    run.clean();
    expect(run.sim.score).toBe(0);
  };

  it('driving straight, however fast and close to a wall', () => nothing(() => ({ speed: 50, x: 5.5 })));
  it('a slight twitch of the tail', () => nothing(() => ({ angle: 0.2 })));
  it('crawling sideways', () => nothing(() => ({ angle: 0.6, speed: 8 })));
  it('spinning on the spot', () => nothing((i) => ({ angle: ((i % 63) - 31) / 10, speed: 0 })));
  it('sliding backwards', () => nothing(() => ({ angle: 3, speed: 20, along: -20 })));

  it('driving the same road again', () => {
    const run = puppet();
    run.hold(2, { angle: 0.4 });
    run.clean();
    const score = run.sim.score;
    for (let i = 0; i < 5; i++) {
      run.hold(3, { along: -15 });
      run.hold(2, { angle: 0.4 });
      run.clean();
    }
    expect(run.sim.score).toBe(score);
  });
});

describe('With the physics of the game', () => {
  function real(trackId: string, model: string, seconds: number, input: ((sim: Simulation) => Partial<Controls>) | null, slippery = false) {
    const track = loadTrack(trackId);
    const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
    sim.fit({ spec: CARS.find((c) => c.model === model)!.spec, compound: 'street' });
    if (slippery) sim.assists = { ...DEFAULT_ASSISTS, stability: false, traction: false, steering: 'simulation' };
    const rules = drift({ laps: 2 });
    rules.start(sim, { track, seed: 1, level: 0.5 });
    sim.mode = 'playing';
    for (let i = 0; i < seconds / SIM_DT; i++) {
      sim.step(SIM_DT, { ...neutral(), ...input?.(sim) }, input === null);
      rules.step(sim, SIM_DT);
    }
    return rules.stop(sim).headline.value;
  }

  it('a clean lap on grip scores next to nothing', () => {
    for (const { model } of CARS) expect(real('copperyard', model, 75, null), model).toBeLessThan(150);
    expect(real('whitepine', 'h7', 150, null)).toBeLessThan(150);
  }, 120_000);

  it('doughnuts and small circles score next to nothing', () => {
    for (const { model } of CARS) {
      for (const trackId of ['copperyard', 'whitepine']) {
        const circles = real(trackId, model, 60, () => ({ throttle: 1, steer: 1 }), true);
        const tugs = real(trackId, model, 60, (sim) => ({ throttle: 0.8, steer: 1, handbrake: sim.time % 3 < 1 }), true);
        expect(Math.max(circles, tugs), `${model} ${trackId}`).toBeLessThan(250);
      }
    }
  }, 120_000);

  it('a handbrake turn on snow scores with every car and the standard driving aids', () => {
    const track = loadTrack('whitepine');
    for (const { model, spec } of CARS) {
      // An endless snow field, so that only the slide counts and not where it leads.
      const sim = new Simulation(1, new EventBus(), pad('packedSnow'));
      sim.fit({ spec, compound: 'street' });
      sim.dynamics.compound = spec.tyres.snow;
      const rules = drift();
      rules.start(sim, { track, seed: 1, level: 0.5 });
      sim.reset(1, { s: 0, x: 0, speed: 21, traffic: 0 });
      sim.mode = 'playing';
      for (let i = 0; i < 3 / SIM_DT; i++) {
        const t = i * SIM_DT;
        // Off the throttle for the handbrake: four driven wheels would pull the car straight.
        sim.step(SIM_DT, { ...neutral(), throttle: t < 0.9 ? 0 : 1, steer: t > 0.2 && t < 1.8 ? 1 : 0, handbrake: t > 0.2 && t < 1.3 }, false);
        sim.player.x = 0;
        rules.step(sim, SIM_DT);
      }
      const view = {} as Mutable<SessionView>;
      rules.show(sim, view);
      expect(view.drift!.points + sim.score, model).toBeGreaterThan(100);
    }
  });
});

describe('The end of a run', () => {
  it('banks the open combo at the finish line', () => {
    const run = puppet({}, 'whitepine');
    run.sim.player.s = run.rules.finish! - 40;
    run.hold(3, { angle: 0.4 });
    expect(run.outcome()).toMatchObject({ title: 'Run complete', won: true, counts: true });
    expect(run.outcome()!.headline.value).toBeGreaterThan(0);
    expect(run.outcome()!.figures[0]).toMatchObject({ label: 'Best drift' });
  });

  it('keeps only what is banked when the player ends it early', () => {
    const run = puppet();
    run.hold(1, { angle: 0.4 });
    run.clean();
    const { score } = run.sim;
    run.hold(1, { angle: 0.4 });
    expect(run.rules.stop(run.sim)).toMatchObject({ won: false, headline: { value: score } });
  });

  it('is not won without a single slide', () => {
    const run = puppet({}, 'whitepine');
    run.sim.player.s = run.rules.finish! - 1;
    run.hold(0.5);
    expect(run.outcome()).toMatchObject({ title: 'Run complete', won: false });
  });

  it('can be taken back', () => {
    const run = puppet();
    run.hold(1, { angle: 0.4 });
    const memory = run.rules.memory!.save();
    const { points } = run.view.drift!;
    run.clean();
    run.rules.memory!.load(memory);
    run.rules.show(run.sim, run.view);
    expect(run.view.drift).toMatchObject({ points, banked: 0 });
  });
});

describe('Drift events', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('are open to everybody on two city circuits and the snow road', () => {
    const events = EVENTS.filter((e) => e.modeId === 'drift');
    expect(events.map((e) => e.trackId)).toEqual(['copperyard', 'lantern-mile', 'whitepine']);
    for (const e of events) {
      expect(e).toMatchObject({ reputation: 0, opponents: 0 });
      expect(e.par).toBeGreaterThan(0);
    }
  });

  it('keep the best score beside an older save, pay, and say when a combo is safe', () => {
    const store = new Map([['nsr-save', JSON.stringify({ version: 8, credits: 100, bests: { 'boulevard-weave': 4000 } })]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    const { sim, session, bus } = openSession('copperyard');
    let chimes = 0;
    bus.on('game:banked', () => chimes++);
    session.actions.enter!({ eventId: 'copperyard-drift', modeId: 'drift', trackId: 'copperyard', difficultyId: null, condition: null, time: null });
    const hold = (seconds: number, yaw: number) => {
      for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
        Object.assign(sim.player, { yaw, speed: 22, x: 0, s: sim.player.s + 22 * SIM_DT });
        session.step(SIM_DT);
      }
    };
    hold(3, 0.5);
    hold(BANK_SECONDS + 0.1, 0);
    expect(chimes).toBe(1);
    const { score } = sim;
    sim.player.s = 2 * loadTrack('copperyard').length;
    hold(0.1, 0);
    const results = session.view.results!;
    expect(results.headline).toMatchObject({ label: 'Drift score', value: score, record: true });
    expect(results.figures.map((f) => f.label)).toContain('Best drift');
    expect(results.rewards.some((r) => r.unit === 'credits')).toBe(true);
    const save = parseSave(JSON.parse(store.get('nsr-save')!));
    expect(save.bests).toMatchObject({ 'copperyard-drift': score, 'boulevard-weave': 4000 });
  });
});
