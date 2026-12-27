import { describe, expect, it } from 'vitest';
import { finishLine } from '../../src/core/finishLine';
import { Rng } from '../../src/core/rng';
import type { SurfaceSample } from '../../src/core/track';
import { loadTrack } from '../../src/core/tracks';
import { SnowField } from '../../src/world/snow/field';

describe('snow beside the road', () => {
  const track = loadTrack('whitepine');
  const field = new SnowField(track, new Rng(1).fork('snow-field'));
  const out: SurfaceSample = { height: 0, normal: [0, 1, 0], wet: 0, water: 0, curvature: 0, kind: 'asphalt' };
  const land = 60;

  it('leaves the road itself as it was', () => {
    const plain = track.surface(land, 1, out).height;
    track.relief = field.relief;
    expect(track.surface(land, 1, out).height).toBe(plain);
  });

  it('raises the bank gently, below what is drawn, and calls it deep snow', () => {
    track.relief = field.relief;
    const half = field.profile(land).half;
    let before = field.relief.height(land, half);
    for (let d = 0.1; d < 7; d += 0.1) {
      const x = half + d;
      const height = field.relief.height(land, x);
      expect(height).toBeLessThanOrEqual(Math.max(0, field.height(land, x)) + 1e-6);
      expect(Math.abs(height - before) / 0.1).toBeLessThan(0.8);
      before = height;
      expect(track.surface(land, x, out).kind).toBe('deepSnow');
    }
  });

  it('has ice on the lake', () => {
    track.relief = field.relief;
    let ice = 0;
    let all = 0;
    for (let s = 0; s < track.length; s += 4) {
      if (field.profile(s).lake < 0.99) continue;
      all++;
      if (track.surface(s, 0, out).kind === 'ice') ice++;
    }
    expect(all).toBeGreaterThan(50);
    expect(ice / all).toBeGreaterThan(0.4);
  });

  it('has level ground beside the road where cars stop after the finish', () => {
    // The cars need 290 m from the line to stop.
    expect(track.length - finishLine(track)).toBeGreaterThan(300);
    for (let d = 1; d < 14; d += 0.5) expect(Math.abs(field.height(track.length - 80, field.profile(track.length - 80).half + d))).toBeLessThan(0.1);
  });
});
