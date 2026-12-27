import { expect, it } from 'vitest';
import { MAP_OFFERS } from '../../src/core/maps';
import { parseSettings } from '../../src/core/settings';

it('defaults to the look of the reel and clamps bad input', () => {
  expect(parseSettings('')).toEqual({ motionBlur: 1, lensDrops: true, dynamicResolution: true, weather: 'rain', timeOfDay: 'night' });
  expect(parseSettings('?blur=0&drops=0&weather=storm')).toMatchObject({ motionBlur: 0, lensDrops: false, weather: 'storm' });
  expect(parseSettings('?weather=rainyDay')).toMatchObject({ weather: 'rain', timeOfDay: 'day' });
  expect(parseSettings('?weather=storm&time=dusk')).toMatchObject({ weather: 'storm', timeOfDay: 'dusk' });
  expect(parseSettings('?blur=x&time=noon')).toMatchObject({ motionBlur: 1, timeOfDay: 'night' });
});

it('knows every condition that the city offers', () => {
  const { conditions } = MAP_OFFERS.find(({ id }) => id === 'city')!;
  const shown = conditions.map(({ id }) => parseSettings(`?weather=${id}`)).map(({ weather, timeOfDay }) => `${weather} ${timeOfDay}`);
  expect(shown[0]).toBe('rain night');
  expect(new Set(shown).size).toBe(conditions.length);
});