import { expect, it } from 'vitest';
import { parseSettings } from '../../src/core/settings';

it('defaults to the look of the reel and clamps bad input', () => {
  expect(parseSettings('')).toEqual({ motionBlur: 1, lensDrops: true, dynamicResolution: true, weather: 'rain', timeOfDay: 'night' });
  expect(parseSettings('?blur=0&drops=0&weather=storm')).toMatchObject({ motionBlur: 0, lensDrops: false, weather: 'storm' });
  expect(parseSettings('?blur=x&time=noon')).toMatchObject({ motionBlur: 1, timeOfDay: 'night' });
});
