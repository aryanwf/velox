import { Color } from 'three';
import { expect, it } from 'vitest';
import { createEnvironment } from '../../src/core/environment';

it('starts as a clear day and does not share state between maps', () => {
  const a = createEnvironment();
  const b = createEnvironment({ grade: 'goldenHour', fog: { color: new Color(1, 1, 1), density: 0.01, sunColor: new Color(1, 1, 1) } });
  expect(a).toMatchObject({ night: 0, wetness: 0, shadows: null, precipitation: { kind: 'none' } });
  a.sun.direction.set(0, 1, 0);
  expect(b.sun.direction.y).not.toBe(1);
  expect(b.fog.density).toBe(0.01);
});
