import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { CARS } from '../../src/game/car/cars';
import { neutral } from '../../src/game/controls';
import { openSession } from './openSession';

/** Faster than the drive behind the menus goes, so that every car is in one of its top gears. */
const FAST = 75;

describe('another car while the drive behind the menus goes on', () => {
  const rich = JSON.stringify({ version: 10, credits: 1_000_000 });
  beforeAll(() => vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'nsr-save' ? rich : null), setItem() {}, removeItem() {} }));
  afterAll(() => vi.unstubAllGlobals());

  it.each(CARS.map((c) => [c.model] as const))('drives on after a change from the %s to any other', (from) => {
    const { sim, session } = openSession('boulevard');
    for (const { model } of CARS) session.actions.buyCar(model);
    for (const { model, name, spec } of CARS) {
      for (const speed of [0, 30, 56, FAST]) {
        session.actions.selectCar!(from);
        sim.reset(1, { speed, traffic: 0 });
        sim.step(SIM_DT, neutral(), false);
        session.actions.selectCar!(model);
        expect(sim.dynamics.spec.name).toBe(name);
        for (let i = 0; i < 1 / SIM_DT; i++) sim.step(SIM_DT, neutral(), false);
        const { player, dynamics } = sim;
        const state = [player.s, player.x, player.speed, player.rpm, dynamics.vx];
        expect(state.every(Number.isFinite), `${from} to ${model} at ${speed} m/s: ${state.join(', ')}`).toBe(true);
        // Nor was it saved by being put back on the road.
        expect(sim.me.resets, `${from} to ${model} at ${speed} m/s`).toBe(0);
        expect(dynamics.drivetrain.gear).toBeLessThanOrEqual(spec.gears.ratios.length);
      }
    }
  });

  it('keeps the gear where the new car has it', () => {
    const { sim, session } = openSession('boulevard');
    session.actions.buyCar('muscle');
    session.actions.selectCar!('h7');
    sim.dynamics.drivetrain.gear = 4;
    session.actions.selectCar!('muscle');
    expect(sim.dynamics.drivetrain.gear).toBe(4);
  });
});
