import { describe, expect, it } from 'vitest';
import type { QualityName } from '../../src/core/config';
import { drawnSize } from '../../src/render/drawnSize';
import { RESOLUTION_STEPS, ResolutionGovernor } from '../../src/render/resolution';
import { frameTime, run, type Machine } from './machine';

const SCREEN = { width: 1920, height: 1080 };

/** The governor as render uses it: what is drawn, as a share of the canvas per side, may be the same at two steps. */
function governed(quality: QualityName, capped: boolean) {
  const governor = new ResolutionGovernor();
  const share = (step: number) => drawnSize(SCREEN, quality, capped, step).width / SCREEN.width;
  return {
    governor,
    shares: RESOLUTION_STEPS.map(share),
    get scale() {
      return share(governor.scale);
    },
    frame: (ms: number) => governor.frame(ms),
  };
}

const CASES = [['high', true], ['medium', true], ['medium', false], ['low', false]] as const;

describe('the automatic resolution where two steps draw the same size', () => {
  it('settles at a size that reaches 60 fps, or the smallest that helps, without going to and fro', () => {
    for (const [quality, capped] of CASES) {
      for (const card of [12, 19, 22, 26, 30, 37, 45, 80]) {
        const drawn = governed(quality, capped);
        const machine: Machine = { card };
        const name = `${quality}${capped ? ' capped' : ''} ${card} ms`;
        const first = run(drawn, 300, machine);
        const settled = drawn.scale;
        expect(first.seen.length - 1, name).toBeLessThanOrEqual(12);
        const times = drawn.shares.map((scale) => frameTime(machine, scale));
        const reached = times.findIndex((ms) => ms <= 17.6);
        if (reached >= 0) expect(settled, name).toBe(drawn.shares[reached]);
        else expect(frameTime(machine, settled), name).toBeLessThanOrEqual(Math.max(Math.min(...times), times[0]! * 0.9) * 1.05);
        run(drawn, 300, machine);
        expect(drawn.scale, name).toBe(settled);
      }
    }
  });

  it('gives the sharpness back when the picture gets cheaper', () => {
    for (const [quality, capped] of CASES) {
      const drawn = governed(quality, capped);
      run(drawn, 120, { card: 90 });
      run(drawn, 900, { card: 8 });
      expect(drawn.scale, `${quality} ${capped}`).toBe(drawn.shares[0]);
      expect(drawn.governor.scale).toBe(1);
    }
  });

  it('stays at the start where the processor is the limit', () => {
    for (const [quality, capped] of CASES) {
      const drawn = governed(quality, capped);
      run(drawn, 300, { card: 10, processor: 28 });
      expect(drawn.scale, `${quality} ${capped}`).toBe(drawn.shares[0]);
    }
  });
});
