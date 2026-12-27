import { expect, test } from 'vitest';
import { strengthOf } from '../../src/game/career/garage';
import { rewindsText } from '../../src/ui/format';
import { reach } from '../../src/ui/garage';

test('the camera of the garage stands further away the longer the car looks', () => {
  const [side, front] = [reach('muscle', Math.PI / 2, 0.29), reach('muscle', 0, 0.29)];
  expect(side).toBeGreaterThan(front);
  expect(side).toBeGreaterThan(reach('hatch', Math.PI / 2, 0.29));
  // Half the length, seen from the near side of the car.
  expect(side).toBeCloseTo(4.85 / 2 / 0.29 + 1.95 / 2, 3);
});

test('a car is for what sets it apart, not for its longest bar', () => {
  const all = [[0.9, 0.5, 0.5, 0.5], [0.9, 0.9, 0.2, 0.2]];
  expect(strengthOf(all[0]!, all)).toBe('Fast bends');
  expect(strengthOf(all[1]!, all)).toBe('Straight lines');
});

test('rewinds are counted in words', () => {
  expect([null, 0, 1, 3].map(rewindsText)).toEqual(['Rewind as often as you like', 'No rewinds', '1 rewind', '3 rewinds']);
});
