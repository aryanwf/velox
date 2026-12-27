import { expect, it } from 'vitest';
import { MAP_OFFERS } from '../../src/core/maps';
import { parseSettings } from '../../src/core/settings';

it('defaults to the look of the reel and clamps bad input', () => {
  expect(parseSettings('')).toEqual({ motionBlur: 1, lensDrops: true, dynamicResolution: true, weather: 'rain', timeOfDay: 'night', look: 'natural' });
  expect(parseSettings('?blur=0&drops=0&weather=storm')).toMatchObject({ motionBlur: 0, lensDrops: false, weather: 'storm' });
  expect(parseSettings('?weather=storm&time=dusk')).toMatchObject({ weather: 'storm', timeOfDay: 'dusk' });
  expect(parseSettings('?blur=x&time=noon')).toMatchObject({ motionBlur: 1, timeOfDay: 'night', look: 'natural' });
});

it('knows the weather and times of day that the city offers', () => {
  const { conditions, times = [] } = MAP_OFFERS.find(({ id }) => id === 'city')!;
  expect(conditions.map(({ id }) => parseSettings(`?weather=${id}`).weather)).toEqual(conditions.map(({ id }) => id));
  expect(times.map(({ id }) => parseSettings(`?time=${id}`).timeOfDay)).toEqual(times.map(({ id }) => id));
  expect(parseSettings('')).toMatchObject({ weather: conditions[0]!.id, timeOfDay: times[0]!.id });
});
