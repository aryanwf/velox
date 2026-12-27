import { describe, expect, it } from 'vitest';
import { RESOLUTION_STEPS, ResolutionGovernor } from '../../src/render/resolution';

/** Runs for some seconds with a frame time that depends on the scale; returns every scale it went through. */
function run(governor: ResolutionGovernor, seconds: number, cost: (scale: number) => number): number[] {
  const seen = [governor.scale];
  for (let t = 0; t < seconds; ) {
    const ms = cost(governor.scale);
    t += ms / 1000;
    if (governor.frame(ms)) seen.push(governor.scale);
  }
  return seen;
}

describe('ResolutionGovernor', () => {
  it('stays sharp while frames are fast', () => {
    expect(run(new ResolutionGovernor(), 60, () => 16.7)).toEqual([1]);
  });

  it('drops until 60 fps is reached, and rarely tries again', () => {
    const governor = new ResolutionGovernor();
    // Pays for pixels, and shows on a 60 Hz screen.
    const seen = run(governor, 120, (scale) => (24 * scale * scale > 16.6 ? 24 * scale * scale : 16.7));
    expect(seen.slice(0, 3)).toEqual([1, 0.87, 0.75]);
    expect(Math.min(...seen)).toBe(0.75);
    // Two changes per attempt; each failed attempt doubles the wait.
    expect(seen.length).toBeLessThan(13);
  });

  it('gives the resolution back when dropping it does not help', () => {
    const governor = new ResolutionGovernor();
    run(governor, 20, () => 25);
    expect(governor.scale).toBe(1);
  });

  it('ignores single hitches and never leaves the steps', () => {
    const governor = new ResolutionGovernor();
    for (let i = 0; i < 2000; i++) governor.frame(i % 50 === 0 ? 400 : i % 9 === 0 ? 40 : 12);
    expect(governor.scale).toBe(1);
    run(governor, 60, (scale) => 80 * scale);
    expect(RESOLUTION_STEPS).toContain(governor.scale);
  });
});
