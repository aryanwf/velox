import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import { TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { junctions } from '../../src/world/highway/ramps';
import { crossSection } from '../../src/world/highway/section';
import { parkAtServices, servicesAt } from '../../src/world/highway/service';

const track = loadTrack('varnmoor');
const c = crossSection(track);
const at = servicesAt(junctions(track, c).find((j) => j.service)!, c);
const parked = parkAtServices(at, new Rng(1).fork('services'));
const spec = (type: number) => TRAFFIC_SPECS[type]!;

describe('vehicles at the services', () => {
  it('are few enough to be drawn all at once, and well off the road', () => {
    expect(parked.length).toBeGreaterThan(20);
    expect(parked.length).toBeLessThanOrEqual(72);
    for (const v of parked) expect(v.x - spec(v.type).length / 2).toBeGreaterThan(track.edge(v.s, 1) + 10);
  });

  it('do not stand in each other', () => {
    const box = (v: (typeof parked)[number]) => {
      const [sin, cos] = [Math.abs(Math.sin(v.yaw)), Math.abs(Math.cos(v.yaw))];
      const { length, width } = spec(v.type);
      return { x: (sin * length + cos * width) / 2, s: (cos * length + sin * width) / 2 };
    };
    parked.forEach((a, i) => parked.slice(i + 1).forEach((b) => {
      const [p, q] = [box(a), box(b)];
      expect(Math.abs(a.x - b.x) > p.x + q.x || Math.abs(a.s - b.s) > p.s + q.s).toBe(true);
    }));
  });

  it('include exactly one patrol car', () => {
    expect(parked.filter((v) => spec(v.type).name === 'police')).toHaveLength(1);
  });
});
