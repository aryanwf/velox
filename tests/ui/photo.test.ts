import { expect, test } from 'vitest';
import { PHOTO_RANGE } from '../../src/core/ui';
import { GRADES, withLook } from '../../src/render/grades';
import { lensAngle, lensName } from '../../src/ui/photo';

test('a lens keeps its angle under the name it has on a camera', () => {
  for (const degrees of PHOTO_RANGE.lens) expect(lensAngle(lensName(degrees))).toBeCloseTo(degrees, 6);
  expect(lensName(PHOTO_RANGE.lens[0])).toBeGreaterThan(lensName(PHOTO_RANGE.lens[1]));
});

test('the natural look leaves the grade of the place alone, and black and white has no colour', () => {
  expect(withLook(GRADES.neon, 'natural')).toBe(GRADES.neon);
  expect(withLook(GRADES.neon, 'mono').saturation).toEqual([0, 0]);
  expect(withLook(GRADES.neon, 'warm').highlights[0]).toBeGreaterThan(withLook(GRADES.neon, 'cold').highlights[0]);
});
