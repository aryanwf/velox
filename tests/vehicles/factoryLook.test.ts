import { expect, it } from 'vitest';
import { defaultVehicleConfig } from '../../src/core/vehicleConfig';
import { parseSave } from '../../src/game/save';

const former = () => {
  const config = defaultVehicleConfig('h7');
  config.paint = {
    primary: { color: '#e6ad0c', finish: 'satin' }, secondary: { color: '#98a5ad', finish: 'matte' },
    accent: { color: '#101214', finish: 'satin' }, trim: { color: '#14171a', finish: 'satin' },
  };
  return { ...config, livery: 'works', wear: 0.6, number: '07' };
};
const load = (config: object, version = 6) => parseSave({ version, model: 'h7', cars: { h7: { config } } }).cars.h7!.config;

it('gives the new factory look to a car in the former one, and to nobody else', () => {
  expect(load(former())).toEqual(defaultVehicleConfig('h7'));
  expect(load({ ...former(), number: '55' })).toMatchObject({ number: '55', livery: 'band' });
  const own = former();
  own.paint.primary.color = '#c23a1e';
  expect(load(own)).toEqual(own);
  const glossy = former();
  glossy.paint.primary.finish = 'gloss';
  expect(load(glossy)).toEqual(glossy);
  // Whoever picks the former colours from now on keeps them.
  expect(load(former(), 7)).toEqual(former());
});

it('takes the two stripes off a muscle coupe in factory paint', () => {
  const stripes = { ...defaultVehicleConfig('muscle'), livery: 'stripes' };
  const save = (config: object, version = 6) => parseSave({ version, model: 'muscle', cars: { h7: {}, muscle: { config } } }).cars.muscle!.config.livery;
  expect(save(stripes)).toBe('band');
  expect(save(stripes, 7)).toBe('stripes');
  expect(save({ ...stripes, paint: { ...stripes.paint, primary: { color: '#c23a1e', finish: 'gloss' } } })).toBe('stripes');
});

it('repaints a rally hatch in factory paint', () => {
  const orange = defaultVehicleConfig('hatch');
  orange.paint.primary.color = '#e0641a';
  orange.paint.secondary.color = '#e9e6de';
  expect(parseSave({ version: 6, cars: { hatch: { config: orange } } }).cars.hatch!.config).toEqual(defaultVehicleConfig('hatch'));
});
