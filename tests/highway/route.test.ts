import { describe, expect, it } from 'vitest';
import { loadTrack, TRACKS } from '../../src/core/tracks';
import { crossSection, LAMP } from '../../src/world/highway/section';
import { vergeHeight } from '../../src/world/highway/terrain';

const ids = Object.values(TRACKS).filter((t) => t.map === 'highway').map((t) => t.id);

describe.each(ids)('highway route %s', (id) => {
  const track = loadTrack(id);
  const c = crossSection(track);

  it('is a long loop without a tight bend', () => {
    expect(track.closed).toBe(true);
    expect(track.length).toBeGreaterThan(8000);
    for (const corner of track.corners) expect(corner.radius).toBeGreaterThan(850);
  });

  it('has four lanes everywhere and a fifth at the ramps', () => {
    const open = new Set<number>();
    for (let s = 0; s < track.length; s += 16) open.add(track.lanes(s).length);
    expect([...open].sort()).toEqual([4, 5]);
  });

  it('keeps the carriageways apart and fits whole lamps and dashes into the lap', () => {
    expect(c.medianRight - c.medianLeft).toBeGreaterThan(3);
    expect(c.farEdge).toBeLessThan(c.farInner - c.farLanes * c.laneWidth);
    for (const pitch of [c.lampSpacing, c.dashPitch]) expect(Math.abs((c.lap / pitch) - Math.round(c.lap / pitch))).toBeLessThan(1e-6);
    expect(c.vergeLamp + LAMP.vergeArm).toBeGreaterThan(c.rightMost);
  });

  it('has terrain that meets itself after a lap', () => {
    for (const off of [2, 20, 120]) expect(vergeHeight(c.lap, 0, 1, off)).toBeCloseTo(vergeHeight(c.lap, c.lap, 1, off), 5);
  });
});
