import { expect, it } from 'vitest';
import { SIREN_CYCLES } from '../../src/vehicles/trafficMaterial';

it('flashes the police light bar less than three times a second, red and blue together', () => {
  expect(2 * SIREN_CYCLES).toBeLessThan(3);
});
