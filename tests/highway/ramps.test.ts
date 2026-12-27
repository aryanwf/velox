import { describe, expect, it } from 'vitest';
import { loadTrack } from '../../src/core/tracks';
import { junctions, levelled, onRamp, railOpen, SERVICE_EDGE, slipGeometry } from '../../src/world/highway/ramps';
import { crossSection } from '../../src/world/highway/section';

const track = loadTrack('varnmoor');
const c = crossSection(track);
const list = junctions(track, c);

describe('highway junctions', () => {
  it('has three bridges and one place with services', () => {
    expect(list).toHaveLength(4);
    expect(list.filter((j) => j.service)).toHaveLength(1);
  });

  it.each(list.map((j) => [Math.round(j.middle), j] as const))('has ramps at %i m that leave the fifth lane and arrive clear of the road', (_, j) => {
    const lane = c.rightMost - c.outerShoulder - c.laneWidth / 2;
    expect(j.exit.from).toBeLessThan(j.exit.to);
    expect(j.exit.to).toBeLessThan(j.entry.from);
    expect(j.entry.from).toBeLessThan(j.entry.to);
    for (const [slip, near, far] of [[j.exit, j.exit.from, j.exit.to], [j.entry, j.entry.to, j.entry.from]] as const) {
      expect(slip.at(near).x).toBeCloseTo(lane, 5);
      expect(slip.at(near).y).toBeCloseTo(0, 5);
      expect(slip.at(far).x).toBeGreaterThan(c.rightMost + SERVICE_EDGE);
      // The rail opens once, where the ramp crosses it, and level ground lies under all of it.
      let gaps = 0;
      for (let s = slip.from, open = false; s <= slip.to; s += 2) {
        const now = railOpen(list, track, s);
        if (now && !open) gaps++;
        open = now;
        expect(levelled(list, s)).toBeCloseTo(1, 5);
        expect(onRamp(list, s, slip.at(s).x)).toBe(true);
      }
      expect(gaps).toBe(1);
    }
  });

  it('builds ramps from finite numbers only', () => {
    for (const { exit, entry } of list) {
      for (const slip of [exit, entry]) {
        const { road, banks } = slipGeometry(track, slip);
        for (const geometry of [road, ...banks]) {
          for (const name of ['position', 'normal', 'aRoad']) expect(Array.from(geometry.getAttribute(name).array).every(Number.isFinite)).toBe(true);
        }
      }
    }
  });
});
