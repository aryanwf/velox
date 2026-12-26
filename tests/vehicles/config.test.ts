import { expect, test } from 'vitest';
import { defaultVehicleConfig, parseVehicleConfig } from '../../src/core/vehicleConfig';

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
