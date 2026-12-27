import { describe, expect, it } from 'vitest';
import { RESOLUTION_STEPS, ResolutionGovernor } from '../../src/render/resolution';
import { frameTime, run, type Machine } from './machine';

const LOWEST = RESOLUTION_STEPS.at(-1)!;
const CARDS = [8, 12, 15, 19, 22, 26, 30, 37, 45, 60, 80, 110, 150];
const SCREENS: Omit<Machine, 'card'>[] = [{ hz: 60 }, { hz: 75 }, { hz: 120 }, { hz: 144 }, { hz: 165 }, { hz: 144, variable: true }];

/** The sharpest step that reaches 60 fps, else the sharpest that is as fast as any, if lowering helps at all. */
function ideal(machine: Machine): number {
  const times = RESOLUTION_STEPS.map((scale) => frameTime(machine, scale));
  const best = Math.min(...times);
  const aim = times.findIndex((ms) => ms <= 17.6);
  return RESOLUTION_STEPS[aim >= 0 ? aim : best > times[0]! * 0.9 ? 0 : times.findIndex((ms) => ms <= best * 1.05)]!;
}

describe('ResolutionGovernor', () => {
  it('keeps lowering until a slower card reaches 60 fps on a 60 Hz screen', () => {
    for (const card of [22, 26]) {
      const governor = new ResolutionGovernor();
      run(governor, 60, { card });
      expect(governor.scale, `${card} ms`).toBeLessThan(0.87);
      expect(run(governor, 5, { card }).fps, `${card} ms`).toBeGreaterThan(55);
    }
  });

  it('lowers a card that never gets below 100 ms', () => {
    const governor = new ResolutionGovernor();
    run(governor, 60, { card: 180 });
    expect(governor.scale).toBe(LOWEST);
  });

  it('settles on the right step for every card and screen, with few changes', () => {
    for (const screen of SCREENS) {
      for (const card of CARDS) {
        const machine = { card, ...screen };
        const name = JSON.stringify(machine);
        const governor = new ResolutionGovernor();
        const { seen } = run(governor, 300, machine);
        expect(governor.scale, name).toBe(ideal(machine));
        expect(seen.length - 1, name).toBeLessThanOrEqual(12);
      }
    }
  });

  it('does not lower a fast card to fill a fast screen', () => {
    for (const hz of [120, 144, 165]) expect(run(new ResolutionGovernor(), 60, { card: 12, hz }).seen).toEqual([1]);
  });

  it('ends sharp where the processor is the limit, and tries ever more rarely', () => {
    for (const hz of [60, 144]) {
      for (const processor of [21, 28, 45, 130]) {
        const governor = new ResolutionGovernor();
        const machine = { card: 10, processor, hz, noise: 0.08 };
        const first = run(governor, 300, machine).seen.length - 1;
        expect(governor.scale, `${processor} ms`).toBe(1);
        // Down to the lowest step and straight back, at most twice in five minutes.
        expect(first, `${processor} ms`).toBeLessThanOrEqual(10);
        expect(run(governor, 300, machine).seen.length - 1, `${processor} ms`).toBeLessThanOrEqual(5);
      }
    }
  });

  it('recovers from a processor that was only busy for a while', () => {
    const governor = new ResolutionGovernor();
    run(governor, 60, { card: 24 });
    const settled = governor.scale;
    run(governor, 60, { card: 24, processor: 40 });
    expect(governor.scale).toBe(1);
    run(governor, 300, { card: 24 });
    expect(governor.scale).toBe(settled);
  });

  it('tries again soon when frames become much slower than what it gave up on', () => {
    const governor = new ResolutionGovernor();
    run(governor, 30, { card: 10, processor: 25 });
    run(governor, 40, { card: 90 });
    expect(governor.scale).toBeLessThan(0.75);
  });

  it('gives sharpness back when the picture gets cheaper', () => {
    const governor = new ResolutionGovernor();
    run(governor, 120, { card: 45 });
    run(governor, 300, { card: 12 });
    expect(governor.scale).toBe(1);
  });

  it('changes little under noise and hitches', () => {
    for (const hz of [60, 144]) {
      for (const card of [12, 22, 40]) {
        const machine = { card, hz, noise: 0.08, hitchEvery: 300 };
        const { seen } = run(new ResolutionGovernor(), 300, machine);
        expect(seen.length - 1, `${card} ms at ${hz} Hz`).toBeLessThanOrEqual(12);
        if (card === 12) expect(seen).toEqual([1]);
      }
    }
  });

  it('ignores hitches, stops and a few long frames in a row', () => {
    const governor = new ResolutionGovernor();
    for (let i = 0; i < 3000; i++) governor.frame(i % 500 < 2 ? 900 : i % 70 === 0 ? 60_000 : i % 50 === 0 ? 400 : 16.7);
    expect(governor.scale).toBe(1);
  });

  it('forgets what it has gathered when interrupted', () => {
    const governor = new ResolutionGovernor();
    for (let i = 0; i < 1000; i++) {
      governor.frame(40);
      if (i % 40 === 0) governor.interrupt();
    }
    expect(governor.scale).toBe(1);
  });
});
