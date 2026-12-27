import { describe, expect, it } from 'vitest';
import { speedCameras } from '../../src/core/speedCameras';
import { loadTrack } from '../../src/core/tracks';
import { flashAt } from '../../src/world/highway/cameras';
import { inTunnel, onRiver } from '../../src/world/highway/landmarks';
import { junctions } from '../../src/world/highway/ramps';
import { crossSection } from '../../src/world/highway/section';

const track = loadTrack('varnmoor');
const cameras = speedCameras(track.id);

describe('speed cameras', () => {
  it('are five, in order, with room between them', () => {
    expect(cameras).toHaveLength(5);
    cameras.forEach((s, i) => expect(s - (cameras[i - 1] ?? 0)).toBeGreaterThan(1200));
  });

  it('stand where four lanes are open, clear of ramps, river and tunnel', () => {
    const list = junctions(track, crossSection(track));
    for (const s of cameras) {
      expect(track.lanes(s)).toHaveLength(4);
      expect(track.edge(s, 1)).toBeCloseTo(track.edge(cameras[0]!, 1), 5);
      expect(onRiver(s, 40) || inTunnel(s, 40)).toBe(false);
      expect(list.some((j) => s > j.exit.from && s < j.entry.to)).toBe(false);
    }
  });

  it('flash as the car crosses the line, and only briefly', () => {
    expect(flashAt(-0.01)).toBe(0);
    expect(flashAt(0.02)).toBeGreaterThan(0.9);
    expect(flashAt(0.4)).toBeLessThan(0.001);
  });
});
