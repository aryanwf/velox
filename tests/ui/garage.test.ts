import { expect, test } from 'vitest';
import { rewindsText } from '../../src/ui/format';
import { reach } from '../../src/ui/garage';

test('the camera of the garage stands further away the longer the car looks', () => {
  const [side, front] = [reach('muscle', Math.PI / 2, 0.29), reach('muscle', 0, 0.29)];
  expect(side).toBeGreaterThan(front);
  expect(side).toBeGreaterThan(reach('hatch', Math.PI / 2, 0.29));
  // Half the length, seen from the near side of the car.
  expect(side).toBeCloseTo(4.85 / 2 / 0.29 + 1.95 / 2, 3);
});

test('rewinds are counted in words', () => {
  expect([null, 0, 1, 3].map(rewindsText)).toEqual(['Rewind as often as you like', 'No rewinds', '1 rewind', '3 rewinds']);
});
