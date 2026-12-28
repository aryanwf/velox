import { describe, expect, it } from 'vitest';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import { BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute } from 'three';
import { crushOf, dentRanges, dentShape, refine, showDents } from '../../src/vehicles/damage';

describe.each(Object.values(PLAYER_SPECS))('dents of the $name', (spec) => {
  const shape = dentShape(spec);
  const [, halfLength, front, rear, radius] = shape;
  const [nose, tail] = crushOf(shape);

  it('has bodywork beyond the tyres that can give way', () => {
    expect(nose).toBeGreaterThan(0.05);
    expect(tail).toBeGreaterThan(0.05);
  });

  it('never pushes a bumper into a tyre, folds included', () => {
    const folds = 0.07 / 2;
    expect(halfLength - nose - folds).toBeGreaterThan(-front + radius);
    expect(halfLength - tail - folds).toBeGreaterThan(rear + radius);
  });
});

describe('long triangles', () => {
  /** A sheet of 2 by 1 m, packed like the exported models: whole numbers, several attributes in one buffer. */
  const sheet = () => {
    const buffer = new InterleavedBuffer(new Int16Array([0, 0, 0, 0, 200, 0, 0, 1000, 200, 100, 0, 1000, 0, 100, 0, 0]), 4);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute('uv', new InterleavedBufferAttribute(buffer, 1, 3));
    geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
    return geometry;
  };

  it('are split until every edge is short, over the same area', () => {
    const geometry = sheet();
    const added = refine(geometry, 30);
    const at = geometry.getAttribute('position');
    const corners = geometry.index!.array.subarray(dentRanges(geometry)[2]);
    expect(corners.length / 3).toBe(2 + added);
    let area = 0;
    for (let i = 0; i < corners.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [at.getX(corners[i + k]!), at.getY(corners[i + k]!)] as const) as [readonly [number, number], readonly [number, number], readonly [number, number]];
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThan(32);
      area += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    }
    expect(area).toBeCloseTo(20_000, -2);
    // The other attribute still runs evenly along the sheet.
    for (let i = 0; i < at.count; i++) expect(geometry.getAttribute('uv').getX(i)).toBeCloseTo(at.getX(i) * 5, -1.5);
  });

  it('may stay long in a region between two that have to bend, and the splitting ends', () => {
    const geometry = sheet();
    const middle = (x: number) => (x > 60 && x < 140 ? 1 : 0);
    const added = refine(geometry, 10, middle);
    expect(added).toBeGreaterThan(100);
    expect(added).toBeLessThan(20_000);
    const at = geometry.getAttribute('position');
    const corners = geometry.index!.array.subarray(dentRanges(geometry)[2]);
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i]!;
      const b = corners[i % 3 === 2 ? i - 2 : i + 1]!;
      if (middle(at.getX(a)) && middle(at.getX(b))) continue;
      expect(Math.hypot(at.getX(a) - at.getX(b), at.getY(a) - at.getY(b))).toBeLessThan(12);
    }
  });

  it('come after those of the model, which stay as they were and are the ones drawn', () => {
    const geometry = sheet();
    const own = [...geometry.index!.array];
    const added = refine(geometry, 30);
    expect(dentRanges(geometry)).toEqual([0, 6, 6, (2 + added) * 3]);
    expect([...geometry.index!.array.subarray(0, 6)]).toEqual(own);
    expect(geometry.index!.array).toBeInstanceOf(Uint16Array);
    expect(geometry.drawRange).toEqual({ start: 0, count: 6 });
    showDents(geometry, true);
    expect(geometry.drawRange).toEqual({ start: 6, count: (2 + added) * 3 });
    showDents(geometry, false);
    expect(geometry.drawRange).toEqual({ start: 0, count: 6 });
    // Once is all it takes.
    const { index } = geometry;
    expect(refine(geometry, 30)).toBe(0);
    expect(geometry.index).toBe(index);
  });

  it('are left alone when they are short enough', () => {
    const geometry = sheet();
    const { index } = geometry;
    expect(refine(geometry, 300)).toBe(0);
    expect(geometry.index).toBe(index);
  });
});
