import { describe, expect, it } from 'vitest';
import { CHUNK_LENGTH, ROAD } from '../../src/core/config';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import { CYCLE_CHUNKS, districtAt, findStretch } from '../../src/world/districts';
import { GLOBES, globeData, ORRERY, orreryGeometry } from '../../src/world/orrery';
import { straightWall, wallFitter } from '../../src/world/wall';
import { ChunkPlan, planChunk, planSteps } from '../../src/world/layout';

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

  it('gives the same street when it is planned in steps between other chunks', () => {
    const [a, b] = [new ChunkPlan(), new ChunkPlan()];
    const steps = [planSteps(a, 4, new Rng(1).fork('chunk', 4), 1), planSteps(b, 5, new Rng(1).fork('chunk', 5), 1)];
    let count = 0;
    while (steps.map((s) => s.next().done).includes(false) || count === 0) count++;
    expect(count).toBeGreaterThan(5);
    for (const [stepped, index] of [[a, 4], [b, 5]] as const) {
      expect(rows(stepped.facades)).toEqual(rows(plan(index).facades));
      expect(rows(stepped.signs)).toEqual(rows(plan(index).signs));
      expect([...stepped.parts].map(([k, l]) => [k, rows(l)])).toEqual([...plan(index).parts].map(([k, l]) => [k, rows(l)]));
    }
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
    for (let i = 0; i < 26; i++) {
      const covered = [0, 0];
      for (const r of rows(plan(i).facades)) {
        const [sx, sz, x] = [r[0]!, r[10]!, r[12]!];
        expect(Math.abs(x) - sx / 2).toBeGreaterThanOrEqual(ROAD.buildingLine - 1e-4);
        if (Math.abs(x) - sx / 2 < 11.5 && sx === 15) covered[x < 0 ? 0 : 1]! += sz;
      }
      for (const c of covered) expect(c).toBeGreaterThan(CHUNK_LENGTH - 9);
    }
  });

  it('keeps every district clear of the road and inside its own stretch', () => {
    const kinds = new Set<string>();
    for (let i = 0; i < CYCLE_CHUNKS; i++) {
      kinds.add(districtAt(i).kind);
      for (const r of rows(plan(i).facades)) {
        const beside = Math.abs(r[12]!) - r[0]! / 2 >= ROAD.buildingLine - 1e-4;
        expect(beside || r[13]! - r[5]! / 2 > ROAD.clearance).toBe(true);
      }
    }
    expect([...kinds].sort()).toEqual(['downtown', 'elevated', 'industrial', 'tunnel']);
    expect(findStretch('tunnel', 0, 25)).toBeNull();
    expect(findStretch('tunnel', 20, 28)).toEqual([26, 30]);
    expect(districtAt(CYCLE_CHUNKS + 3)).toEqual(districtAt(3));
  });

  it('keeps people on the pavement', () => {
    let people = 0;
    for (let i = 0; i < CYCLE_CHUNKS; i++) {
      for (const list of plan(i).people) {
        for (const r of rows(list)) {
          people++;
          expect(Math.abs(r[12]!)).toBeGreaterThan(ROAD.halfWidth + 0.5);
          expect(-r[14]! - r[17]!).toBeGreaterThanOrEqual(-3);
          expect(-r[14]! + r[17]!).toBeLessThanOrEqual(CHUNK_LENGTH + 3);
        }
      }
    }
    expect(people).toBeGreaterThan(200);
  });

  it('keeps buildings out of each other on the tightest circuit', () => {
    const track = loadTrack('proving');
    const p = new ChunkPlan();
    for (let i = 0; i < track.length / CHUNK_LENGTH; i++) {
      planChunk(p, i, new Rng(1).fork('chunk', i), 1, track);
      for (const r of rows(p.facades)) {
        const back = Math.abs(r[12]!) + r[0]! / 2;
        const side = r[12]! < 0 ? -1 : 1;
        const middle = i * CHUNK_LENGTH - r[14]!;
        for (const d of [-0.4, 0, 0.4]) expect(back, `chunk ${i}`).toBeLessThanOrEqual(Math.max(14.5, track.room(middle + d * r[10]!, side)) + 0.6);
      }
      // Nothing solid may stand on the road, whatever the bend.
      for (const name of ['tyreWall', 'catchFence', 'jersey', 'brake1', 'brake2', 'brake3', 'chevronL', 'chevronR'] as const) {
        const list = p.parts.get(name);
        if (list) for (const r of rows(list)) expect(Math.abs(r[12]!), name).toBeGreaterThan(ROAD.halfWidth + 0.4);
      }
    }
  });

  it('spaces windows in drawn metres on both sides of a tight bend', () => {
    const track = loadTrack('proving');
    const corner = track.corners.find((c) => c.radius < 20)!;
    const place = Math.floor(corner.apex / CHUNK_LENGTH);
    const fit = wallFitter(track, place);
    const z = place * CHUNK_LENGTH - corner.apex;
    const inside = Math.sign(corner.angle);
    const [near, far] = [fit(inside, 10, z, 12), fit(-inside, 10, z, 12)];
    expect(near.real).toBeLessThan(8);
    expect(far.real).toBeGreaterThan(16);
    for (const wall of [near, far, fit(1, 10, z - 14, 16), straightWall(1, 10, z, 12)]) {
      let last = wall.at(0);
      for (let i = 1; i <= 10; i++) {
        const next = wall.at((i / 10) * wall.real);
        expect(next).toBeGreaterThan(last);
        last = next;
      }
    }
    expect(far.at(0)).toBeCloseTo(z - 6, 5);
    expect(far.at(far.real)).toBeCloseTo(z + 6, 5);
  });

  it('keeps the Orrery clear of the road and the camera, and the view of it open', () => {
    const track = loadTrack('boulevard');
    const at = (i: number) => planChunk(new ChunkPlan(), i, new Rng(1).fork('chunk', i), 1, track);
    for (const fine of [true, false]) {
      const p = orreryGeometry(fine).getAttribute('position');
      for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < ROAD.buildingLine) expect(p.getY(i)).toBeGreaterThan(9);
    }
    const square = at(ORRERY.chunk);
    expect(square.parts.get('orrery')?.count).toBe(1);
    expect(square.globes.count).toBe(GLOBES.length);
    for (const g of GLOBES) expect(ORRERY.centre - (globeData(g)[0]! + g.size)).toBeGreaterThan(9);
    // Its feet stand in the square, in front of the buildings.
    for (const r of rows(square.facades)) expect(Math.abs(r[12]!) - r[0]! / 2).toBeGreaterThan(24);
    for (let i = 0; i <= ORRERY.chunk + 1; i++) for (const name of ['footbridge', 'pipeBridge', 'cables'] as const) expect(at(i).parts.get(name)?.count ?? 0, `${name} ${i}`).toBe(0);
    for (const i of [0, 3, 5, 76]) expect(at(i).globes.count).toBe(0);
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
