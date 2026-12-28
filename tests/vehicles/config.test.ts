import { expect, test } from 'vitest';
import { defaultVehicleConfig, FACTORY_RIMS, parseVehicleConfig, VEHICLE_MODELS } from '../../src/core/vehicleConfig';

test('a config survives a save and load', () => {
  const config = defaultVehicleConfig('muscle');
  config.paint.primary = { color: '#2040ff', finish: 'pearl' };
  config.parts.spoiler = 'gt';
  config.number = '';
  config.wear = 0;
  expect(parseVehicleConfig(JSON.parse(JSON.stringify(config)))).toEqual(config);
});

test('a damaged save falls back to the default field by field', () => {
  expect(parseVehicleConfig(null)).toEqual(defaultVehicleConfig());
  const config = parseVehicleConfig({
    paint: { primary: { color: 'red', finish: 'gloss' } },
    wear: 7,
    number: '123',
    parts: { spoiler: 'gone', hood: 'scoop' },
  });
  const expected = defaultVehicleConfig();
  expected.paint.primary.finish = 'gloss';
  expected.wear = 1;
  expected.parts.hood = 'scoop';
  expect(config).toEqual(expected);
});

test('wheels survive a save and load, and what is unknown is as sold', () => {
  const config = defaultVehicleConfig('gt');
  config.parts.rims = 'star';
  config.parts.rimSize = 'large';
  config.parts.tyres = 'slick';
  config.wheelPaint = { rim: { color: '#b8913f', finish: 'matte' }, caliper: '#24407a' };
  expect(parseVehicleConfig(JSON.parse(JSON.stringify(config)))).toEqual(config);
  const odd = parseVehicleConfig({ model: 'gt', parts: { rims: 'turbine', rimSize: 'huge', tyres: 'wood' }, wheelPaint: { rim: { color: 'gold' }, caliper: 4 } });
  expect(odd).toEqual(defaultVehicleConfig('gt'));
  expect(parseVehicleConfig({ wheelPaint: { rim: { color: '#B8913F', finish: 'chrome' } } }).wheelPaint.rim).toEqual({ color: '#b8913f', finish: 'metallic' });
});

test('a car’s own design under its other name is the factory’s', () => {
  for (const model of VEHICLE_MODELS) expect(parseVehicleConfig({ model, parts: { rims: FACTORY_RIMS[model] } }).parts.rims).toBe('stock');
});

test('tint, lamps, cabin and ride height survive a save and load, and what is unknown is as sold', () => {
  const config = defaultVehicleConfig('rally');
  config.glass = '#14325a';
  config.glow = '#18c8ff';
  config.head = '#ffc21a';
  config.interior = { dash: '#6b4a30', leather: '#c8b58c', belt: '#1d4fa8' };
  config.parts.spoiler = 'none';
  config.parts.ride = 'low';
  expect(parseVehicleConfig(JSON.parse(JSON.stringify(config)))).toEqual(config);
  const odd = parseVehicleConfig({ model: 'rally', glass: 'blue', head: 7, glow: '#12', interior: { dash: 'tan', belt: null }, parts: { ride: 'airborne', spoiler: 'huge' } });
  expect(odd).toEqual(defaultVehicleConfig('rally'));
  expect(parseVehicleConfig({ interior: 'red' }).interior).toEqual(defaultVehicleConfig().interior);
});

test('a car saved before these choices existed looks as sold', () => {
  for (const model of VEHICLE_MODELS) {
    const { head, interior, parts, ...old } = defaultVehicleConfig(model);
    const { ride, ...before } = parts;
    expect(parseVehicleConfig({ ...old, parts: before })).toEqual(defaultVehicleConfig(model));
  }
});
