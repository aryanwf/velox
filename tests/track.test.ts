import { describe, expect, it } from 'vitest';
import { CHUNK_LENGTH, ROAD } from '../src/core/config';
import { drawnOffset, mod, Track, type SurfaceSample } from '../src/core/track';
import { Rng } from '../src/core/rng';
import { loadTrack, TRACKS } from '../src/core/tracks';

describe.each(Object.keys(TRACKS))('track %s', (id) => {
  const track = loadTrack(id);

  it('is a whole number of chunks and has no jumps', () => {
    expect(track.length % CHUNK_LENGTH).toBeCloseTo(0, 6);
    const last = track.sample(-1);
    for (let s = 0; s <= track.length + 50; s += 1) {
      const p = track.sample(s);
      expect(Math.hypot(p.x - last.x, p.z - last.z)).toBeCloseTo(1, 2);
      expect(Math.abs(p.heading - last.heading)).toBeLessThan(0.08);
      Object.assign(last, p);
    }
  });

  it('says of one thing at a place exactly what the whole sample says', () => {
    const out: SurfaceSample = { height: 0, normal: [0, 1, 0], curvature: 0, kind: 'asphalt', wet: 0, water: 0 };
    const rng = new Rng(2);
    for (let i = 0; i < 2000; i++) {
      const s = rng.range(-50, 2.5 * track.length);
      const x = rng.range(-14, 14);
      const p = track.sample(s);
      expect(track.grade(s)).toBe(p.grade);
      expect(track.banking(s)).toBe(p.bank);
      expect(track.kind(s, x)).toBe(track.surface(s, x, out).kind);
    }
  });

  it('meets itself after a lap', () => {
    if (!track.closed) return;
    const a = track.sample(5);
    const b = track.sample(track.length + 5);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.001);
    expect(Math.abs(b.heading - a.heading)).toBeCloseTo(2 * Math.PI, 5);
    expect(track.chunk(track.length / CHUNK_LENGTH + 3)).toBe(3);
  });

  it('keeps the road clear of the centre of its bends and of its other parts', () => {
    for (let s = 0; s < track.length; s += 4) {
      expect(Math.abs(track.curvature(s)) * track.halfWidth(s)).toBeLessThan(0.5);
      for (const side of [-1, 1] as const) expect(track.room(s, side), `room at ${s} on side ${side}`).toBeGreaterThan(ROAD.buildingLine + 2);
    }
  });
});

describe.each(['lantern-mile', 'copperyard', 'ringway'])('circuit %s', (id) => {
  const track = loadTrack(id);

  it('starts on a straight with room for eight cars', () => {
    const slots = Array.from({ length: 8 }, (_, i) => track.gridSlot(i));
    for (const { s, x } of slots) {
      expect(Math.abs(track.curvature(s)), `slot at ${s}`).toBeLessThan(1 / 400);
      expect(Math.abs(x)).toBeLessThan(track.halfWidth(s) - 1.2);
    }
    slots.forEach((a, i) => slots.slice(i + 1).forEach((b) => expect(Math.abs(a.s - b.s) > 5 || Math.abs(a.x - b.x) > 2.2).toBe(true)));
  });

  it('has checkpoints in order, the last one on the finish line', () => {
    const { checkpoints } = track;
    expect([...checkpoints].sort((a, b) => a - b)).toEqual(checkpoints);
    expect(checkpoints[checkpoints.length - 1]).toBeCloseTo(track.length, 6);
  });
});

describe('Track', () => {
  const track = loadTrack('proving');

  it('finds its corners', () => {
    // Each end of the easing is too gentle to count, which costs up to a degree.
    const angles = track.corners.map((c) => (c.angle * 180) / Math.PI);
    [90, 90, -45, 45, 90, 90].forEach((wanted, i) => expect(Math.abs(angles[i]! - wanted)).toBeLessThan(1.5));
    expect(angles.length).toBe(6);
    expect(track.corners[0]!.radius).toBeCloseTo(18, 0);
  });

  it('covers more centre line on the inside of a bend', () => {
    const { apex } = track.corners[0]!;
    expect(track.progress(apex, 4)).toBeCloseTo(1 / (1 - 4 / 18), 2);
    expect(track.progress(apex, -4)).toBeCloseTo(1 / (1 + 4 / 18), 2);
  });

  it('runs on straight past the ends of a point-to-point route', () => {
    const route = new Track({ id: 'r', name: 'r', map: 'city', closed: false, segments: [{ length: 100 }, { length: 60, radius: 40 }, { length: 100 }] });
    const end = route.sample(route.length);
    const past = route.sample(route.length + 100);
    expect(Math.hypot(past.x - end.x, past.z - end.z)).toBeCloseTo(100, 6);
    expect(route.lap(1e6)).toBe(0);
  });

  it('describes the ground under a wheel', () => {
    const out: SurfaceSample = { height: 0, normal: [0, 1, 0], wet: 0, water: 0, curvature: 0, kind: 'asphalt' };
    expect(track.surface(10, 0, out)).toMatchObject({ height: 0, wet: 0, kind: 'asphalt' });
    expect(track.surface(10, 0, out, 1, 1)).toMatchObject({ water: 1, wet: 1, kind: 'puddle' });
    expect(track.surface(10, 8, out)).toMatchObject({ height: ROAD.kerbHeight, kind: 'pavement' });
    track.surface(10, ROAD.halfWidth + 0.1, out);
    expect(out.normal[0]).toBeLessThan(0);
  });

  it('climbs, dips and banks on the snow stage, but not on the lake', () => {
    const snow = loadTrack('whitepine');
    const heights = Array.from({ length: snow.length / 4 }, (_, i) => snow.sample(i * 4).height);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(8);
    let ice = 0;
    for (let s = 0; s < snow.length; s += 4) {
      const out = snow.surface(s, 0, { height: 0, normal: [0, 1, 0], wet: 0, water: 0, curvature: 0, kind: 'asphalt' });
      expect(Math.hypot(...out.normal)).toBeCloseTo(1, 6);
      expect(snow.height(s, 3)).toBeCloseTo(snow.surface(s, 3, out).height, 6);
      const p = snow.sample(s);
      expect(Math.abs(p.grade)).toBeLessThan(0.13);
      if (snow.segment(s).surface !== 'ice') continue;
      ice += 4;
      expect(Math.abs(p.bank)).toBeLessThan(0.001);
      expect(Math.abs(p.grade)).toBeLessThan(0.001);
    }
    expect(ice).toBeGreaterThan(400);
    // Banked towards the inside of a right-hand bend.
    const right = snow.corners.find((c) => c.angle > 0)!;
    expect(snow.height(right.apex, 3)).toBeLessThan(snow.height(right.apex, -3));
  });

  it('opens and closes lanes on the highway, with traffic the other way behind the median', () => {
    const road = new Track({
      id: 'h', name: 'h', map: 'highway', closed: false, lanes: 4, laneWidth: 3.6, shoulderWidth: 2.8, innerShoulder: 1.2, oncoming: { lanes: 4, median: 5 },
      segments: [{ length: 600 }, { length: 700, radius: 1200, ease: 200, bank: 0.035, climb: 8 }, { length: 500, lanes: 3, ease: 100 }, { length: 700, ease: 100 }],
    });
    expect(road.edge(0, -1)).toBeCloseTo(-8.4, 6);
    const counts = new Set(Array.from({ length: road.length / 8 }, (_, i) => road.lanes(i * 8).length));
    expect([...counts].sort()).toEqual([3, 4]);
    for (let s = 0; s < road.length; s += 16) {
      const lanes = road.lanes(s);
      expect(lanes[0]).toBeCloseTo(-5.4, 6);
      expect(lanes[lanes.length - 1]! + 1.8).toBeLessThanOrEqual(road.edge(s, 1));
    }
    const out: SurfaceSample = { height: 0, normal: [0, 1, 0], wet: 0, water: 0, curvature: 0, kind: 'asphalt' };
    const other = road.oncomingLanes();
    expect(other.length).toBe(4);
    expect(road.surface(100, other[0]!, out).kind).toBe('asphalt');
    expect(road.surface(100, road.edge(100, -1) - 2, out).kind).toBe('pavement');
  });

  it('squeezes only what lies deep inside a bend', () => {
    expect(drawnOffset(6, 1 / 18)).toBe(6);
    expect(drawnOffset(-60, 1 / 18)).toBe(-60);
    expect(drawnOffset(200, 1 / 18)).toBeLessThan(18);
    expect(drawnOffset(20, 1 / 18)).toBeGreaterThan(drawnOffset(15, 1 / 18));
  });

  it('adds the relief of a map to height, slope and kind of surface', () => {
    const track = new Track({ id: 'relief', name: 'Relief', map: 'snow', closed: false, segments: [{ length: 256 }] });
    const out: SurfaceSample = { height: 0, normal: [0, 1, 0], wet: 0, water: 0, curvature: 0, kind: 'asphalt' };
    const plain = track.surface(50, 8, out).height;
    track.relief = { height: (_s, x) => Math.max(0, x - 6) * 0.5, kind: (_s, x) => (x > 6 ? 'deepSnow' : null) };
    track.surface(50, 8, out);
    expect(out.height).toBeCloseTo(plain + 1);
    expect(track.height(50, 8)).toBeCloseTo(out.height);
    expect(out.normal[0] / out.normal[1]).toBeCloseTo(-0.5);
    expect(out.kind).toBe('deepSnow');
    expect(track.surface(50, 0, out).normal[0]).toBeCloseTo(0);
  });
});

describe('wrapping', () => {
  it('gives the very number that the two divisions gave', () => {
    const rng = new Rng(4);
    for (const n of [1, 3, 192, 1234.5678, 9600.000000000002]) {
      const edges = [0, -0, n, -n, 2 * n, n - 1e-13, -1e-13, 1e-300, n * (1 - Number.EPSILON / 2)];
      for (const a of [...edges, ...Array.from({ length: 2000 }, () => rng.range(-3 * n, 3 * n)), ...Array.from({ length: 2000 }, () => rng.range(0, n))]) {
        expect(mod(a, n)).toBe(((a % n) + n) % n);
      }
    }
  });
});
