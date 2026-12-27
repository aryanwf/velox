import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import { plantForest } from '../../src/world/highway/forest';
import { createGroundAt } from '../../src/world/highway/ground';
import { onRiver, valleyTrees } from '../../src/world/highway/landmarks';
import { junctions, onRamp } from '../../src/world/highway/ramps';
import { crossSection } from '../../src/world/highway/section';

const track = loadTrack('varnmoor');
const c = crossSection(track);
const list = junctions(track, c);
const plant = (density: number) => plantForest(track, c, list, new Rng(1).fork('forest'), density, createGroundAt(track, c, list), () => true);

describe('landmarks', () => {
  it('keeps the river clear, and the far banks above the ice', () => {
    expect(plant(1).some((t) => onRiver(t.s))).toBe(false);
    for (const t of valleyTrees(track, new Rng(2), 300)) expect(Number.isFinite(t.y) && Math.abs(t.x) > 200).toBe(true);
  });
  it('lets the ground reach the road at the same height everywhere', () => {
    const at = createGroundAt(track, c, list);
    for (let s = 0; s < c.lap; s += 24) for (const side of [-1, 1] as const) expect(Math.abs(at(s, side, 0).y)).toBeLessThan(0.05);
  });
});

describe('highway forest', () => {
  const trees = plant(1);

  it('is dense, sorted, and within the lap', () => {
    expect(trees.length).toBeGreaterThan(20_000);
    expect(trees.every((t, i) => t.s >= 0 && t.s < c.lap && (i === 0 || trees[i - 1]!.s <= t.s))).toBe(true);
    expect(trees.every((t) => Number.isFinite(t.y))).toBe(true);
  });

  it('keeps off the road and the ramps', () => {
    for (const t of trees) {
      const off = t.x > 0 ? t.x - track.edge(t.s, 1) : c.farEdge - t.x;
      expect(off).toBeGreaterThan(5);
      if (t.x > 0) expect(onRamp(list, t.s, t.x, 1)).toBe(false);
    }
  });

  it('only gets thinner with a lower preset', () => {
    const all = new Set(trees.map((t) => `${t.s}:${t.x}`));
    const few = plant(0.5);
    expect(few.length).toBeLessThan(trees.length);
    expect(few.every((t) => all.has(`${t.s}:${t.x}`))).toBe(true);
  });
});
