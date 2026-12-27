import { describe, expect, it } from 'vitest';
import { ResolutionGovernor } from '../../src/render/resolution';
import { run } from './machine';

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
    expect(governor.scale).toBe(0.56);
  });
});
