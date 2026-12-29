import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import type { GameEvents } from '../../src/core/events';
import { reward } from '../../src/game/career/career';
import { PATROL_CAR } from '../../src/game/car/cars';
import { neutral } from '../../src/game/controls';
import { EVENTS } from '../../src/game/events';
import type { Outcome } from '../../src/game/modes/rules';
import { parseSave } from '../../src/game/save';
import type { Simulation } from '../../src/game/simulation';
import { openSession } from './openSession';

/** What a fault in the physics could leave behind. */
const BREAKS: Readonly<Record<string, (sim: Simulation, value: number) => void>> = {
  s: (sim, v) => void (sim.player.s = v),
  x: (sim, v) => void (sim.player.x = v),
  yaw: (sim, v) => void (sim.player.yaw = v),
  speed: (sim, v) => void (sim.player.speed = v),
  'speed across': (sim, v) => void (sim.dynamics.vx = v),
  'turn rate': (sim, v) => void (sim.dynamics.yawRate = v),
  engine: (sim, v) => void (sim.dynamics.drivetrain.engine = v),
  'a wheel': (sim, v) => void (sim.dynamics.omega[2] = v),
  height: (sim, v) => void (sim.player.bob = v),
};

const run = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < seconds / SIM_DT; i++) sim.step(SIM_DT, neutral(), true);
};

const expectSound = (sim: Simulation) => {
  for (const car of [sim.player, ...sim.rivals]) {
    for (const value of [car.s, car.x, car.yaw, car.speed, car.prevS, car.prevX, car.rpm, car.roll, car.pitch, car.bob, car.damage]) expect(Number.isFinite(value)).toBe(true);
  }
  for (const value of [sim.dynamics.vx, sim.feel.speed, sim.feel.accel, sim.camera.x, sim.camera.yaw, sim.camera.shake, sim.score]) expect(Number.isFinite(value)).toBe(true);
};

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a car whose state is no longer finite', () => {
  it.each(Object.keys(BREAKS))('is put back where it was when its %s breaks', (name) => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const value of [NaN, Infinity]) {
      const { sim } = openSession('boulevard');
      run(sim, 2);
      const before = sim.player.s;
      BREAKS[name]!(sim, value);
      run(sim, SIM_DT);
      expectSound(sim);
      expect(Math.abs(sim.player.s - before)).toBeLessThan(2);
      run(sim, 3);
      expectSound(sim);
      expect(sim.player.s).toBeGreaterThan(before + 20);
      expect(sim.me.resets).toBe(1);
    }
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('says so once, however often it happens', () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sim } = openSession('boulevard');
    for (let i = 0; i < 5; i++) {
      sim.dynamics.vx = NaN;
      run(sim, 0.5);
    }
    expect(sim.me.resets).toBe(5);
    expect(told).toHaveBeenCalledTimes(1);
    expect(told.mock.calls[0]![0]).toContain('the player, Tessark 31');
    expect(told.mock.calls[0]![0]).toContain('vx NaN');
  });

  it('is caught within the step that broke it, before the walls and the sound', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sim, bus } = openSession('boulevard');
    const contacts: GameEvents['game:contact'][] = [];
    bus.on('game:contact', (hit) => contacts.push(hit));
    run(sim, 2);
    // A gear that the car does not have, as a change of car used to leave behind.
    sim.dynamics.drivetrain.gear = 9;
    sim.player.speed = 70;
    for (let i = 0; i < 3 / SIM_DT; i++) {
      run(sim, SIM_DT);
      expectSound(sim);
    }
    expect(sim.me.resets).toBe(1);
    for (const hit of contacts) expect(Number.isFinite(hit.impact + hit.slide + hit.s + hit.x)).toBe(true);
  });

  it('may be an opponent or a patrol car', () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sim } = openSession('boulevard');
    const style = { pace: 50, caution: 1, skill: 0.6 };
    const other = sim.addRival({ name: 'Vex', kind: 'racer', style }, 20, -4, 30);
    const patrol = sim.addRival({ name: 'Unit 1', kind: 'police', style, spec: PATROL_CAR }, -30, 4, 30);
    patrol.racer.pilot.quarry = sim.dynamics;
    run(sim, 2);
    other.racer.car.yawRate = Infinity;
    patrol.state.x = NaN;
    run(sim, SIM_DT);
    expectSound(sim);
    run(sim, 3);
    expectSound(sim);
    expect([other.racer.resets, patrol.racer.resets, sim.me.resets]).toEqual([1, 1, 0]);
    expect(told.mock.calls.map(([text]) => String(text).match(/(racer|police) \d+ \([^)]+\)/)?.[0])).toEqual(['racer 1000 (Vex)', 'police 1001 (Unit 1)']);
  });

  it('can still be taken back in time', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sim, session, drive } = openSession('boulevard');
    session.actions.start('free');
    drive(4);
    sim.player.x = NaN;
    drive(3);
    const { time } = sim;
    for (let i = 0; i < 2 / SIM_DT; i++) session.rewinding(true);
    for (let i = 0; i < 1 / SIM_DT && session.rewinding(false) === true; i++);
    expect(sim.time).toBeLessThan(time);
    drive(2);
    expectSound(sim);
  });

  it('leaves a sound car alone', () => {
    const told = vi.spyOn(console, 'error');
    const { sim } = openSession('boulevard');
    run(sim, 20);
    expect(sim.me.mend()).toBe(false);
    expect(sim.me.resets).toBe(0);
    expect(told).not.toHaveBeenCalled();
  });
});

describe('a result that is not a finite number', () => {
  const saved = () => parseSave(JSON.parse(store.get('nsr-save') ?? '{}'));

  it.each([NaN, Infinity])('is not saved as a best: %s', (value) => {
    const { sim, session, drive } = openSession('boulevard');
    session.actions.start('free');
    drive(1);
    sim.score = 500;
    session.actions.finish();
    const best = { ...saved().bests };
    expect(Object.values(best)).toContain(500);
    session.actions.restart();
    drive(1);
    sim.score = value;
    session.actions.finish();
    expect(saved().bests).toEqual(best);
  });

  it.each([NaN, Infinity])('pays nothing: %s', (value) => {
    const save = parseSave({});
    const { credits, reputation } = save;
    const event = EVENTS.find((e) => e.par !== undefined)!;
    const outcome: Outcome = { title: '', won: true, place: null, headline: { label: '', value, unit: 'points' }, counts: true, figures: [] };
    expect(reward(save, event, outcome, 0, 3, 0.5)).toEqual([]);
    expect([save.credits, save.reputation]).toEqual([credits, reputation]);
  });

  it('leaves no ghost behind', () => {
    const event = EVENTS.find((e) => e.modeId === 'trial' && e.trackId === 'copperyard')!;
    const { sim, session, drive } = openSession('copperyard');
    session.actions.enter!({ eventId: event.id, modeId: 'trial', trackId: 'copperyard', difficultyId: null, condition: null, time: null });
    drive(20);
    sim.time = NaN;
    for (let i = 0; i < 20 && sim.player.s < 1700; i++) drive(10);
    expect(sim.player.s).toBeGreaterThan(1600);
    expect(saved().ghosts).toEqual({});
  });
});
