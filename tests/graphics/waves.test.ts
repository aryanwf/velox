import { expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { createWaveTexture, WAVE_RANGE } from '../../src/render/waves';

it('waves have zero mean slope and a mean square of one', () => {
  const data = createWaveTexture(new Rng(1)).image.data as Uint8Array;
  let x = 0;
  let square = 0;
  for (let i = 0; i < data.length; i += 4) {
    x += (data[i]! / 255 - 0.5) * 2 * WAVE_RANGE;
    square += (data[i + 2]! / 255) * 2 * WAVE_RANGE;
  }
  const count = data.length / 4;
  expect(Math.abs(x / count)).toBeLessThan(0.05);
  expect(square / count).toBeCloseTo(1, 1);
});
