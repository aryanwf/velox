import { describe, expect, it } from 'vitest';
import { VEHICLE_MODELS } from '../../src/core/vehicleConfig';
import { GLASS } from '../../src/render/windscreen';
import { CABINS } from '../../src/vehicles/cockpit';

describe('Rain on the windscreen', () => {
  it.each(VEHICLE_MODELS)('has the glass of the %s where its cabin has it', (model) => {
    const glass = GLASS[model];
    expect(glass).toBeDefined();
    expect([glass!.foot[0], glass!.foot[1], glass!.top[0], glass!.top[1]]).toEqual(CABINS[model].glass);
  });
});
