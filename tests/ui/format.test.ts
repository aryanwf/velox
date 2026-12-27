import { expect, test, vi } from 'vitest';
import { clock, delta, lapTime, ordinal } from '../../src/ui/format';
import { layOut } from '../../src/ui/trackMap';

vi.stubGlobal('document', {});

test('times read as drivers expect them', () => {
  expect(lapTime(87.93)).toBe('1:27.930');
  expect(lapTime(59.9996)).toBe('1:00.000');
  expect(clock(83.4)).toBe('1:23.4');
  expect(delta(-0.2141)).toBe('-0.214');
  expect([1, 2, 3, 4, 11, 12, 21].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '21st']);
});

test('markers move evenly along a track that fits its square', () => {
  const { at } = layOut({ closed: true, points: [[0, 0], [300, 0], [300, 100], [0, 100]] }, 80);
  const steps = at.map((p, i) => Math.hypot(p[0] - at[(i + 1) % 80]![0], p[1] - at[(i + 1) % 80]![1]));
  expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(0.01);
  expect(at.flat().every((v) => v >= 8 - 1e-9 && v <= 92 + 1e-9)).toBe(true);
});
