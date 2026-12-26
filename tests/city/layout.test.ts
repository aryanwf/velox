import { describe, expect, it } from 'vitest';
import { CHUNK_LENGTH, ROAD } from '../../src/core/config';
import { Rng } from '../../src/core/rng';
import { ChunkPlan, planChunk } from '../../src/world/layout';

const plan = (index: number, density = 1) => planChunk(new ChunkPlan(), index, new Rng(1).fork('chunk', index), density);
const rows = (list: { data: Float32Array; count: number; stride: number }) =>
  Array.from({ length: list.count }, (_, i) => Array.from(list.data.subarray(i * list.stride, (i + 1) * list.stride)));

describe('planChunk', () => {
  it('gives the same street for the same seed and index, also in a reused plan', () => {
    const reused = plan(3);
    planChunk(reused, 7, new Rng(1).fork('chunk', 7), 1);
    const fresh = plan(7);
    expect(rows(reused.facades)).toEqual(rows(fresh.facades));
    expect(rows(reused.signs)).toEqual(rows(fresh.signs));
    expect(rows(fresh.facades)).not.toEqual(rows(plan(8).facades));
  });

  it('keeps the same buildings at every density, and only leaves things out', () => {
    for (let i = 0; i < 20; i++) {
      const signs = new Set(rows(plan(i).signs).map(String));
      const low = plan(i, 0.5);
      expect(rows(low.facades).map((r) => r.slice(0, 28))).toEqual(rows(plan(i).facades).map((r) => r.slice(0, 28)));
      expect(rows(low.signs).every((r) => signs.has(String(r)))).toBe(true);
    }
  });

  it('keeps buildings off the pavement and the street wall closed', () => {
    for (let i = 0; i < 40; i++) {
      const covered = [0, 0];
      for (const r of rows(plan(i).facades)) {
        const [sx, sz, x] = [r[0]!, r[10]!, r[12]!];
        expect(Math.abs(x) - sx / 2).toBeGreaterThanOrEqual(ROAD.buildingLine - 1e-4);
        if (Math.abs(x) - sx / 2 < 11.5 && sx === 15) covered[x < 0 ? 0 : 1]! += sz;
      }
      for (const c of covered) expect(c).toBeGreaterThan(CHUNK_LENGTH - 9);
    }
  });

  it('is fast enough to run while driving', () => {
    const p = new ChunkPlan();
    for (let i = 0; i < 300; i++) planChunk(p, i, new Rng(1).fork('chunk', i), 1);
    const times = Array.from({ length: 200 }, (_, i) => {
      const start = performance.now();
      planChunk(p, 300 + i, new Rng(1).fork('chunk', 300 + i), 1);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    console.log(`planChunk: median ${times[100]!.toFixed(3)} ms, p95 ${times[190]!.toFixed(3)} ms`);
    // The median, because other programs on the laptop slow down single runs.
    expect(times[100]).toBeLessThan(2);
  });
});
