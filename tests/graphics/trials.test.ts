import { describe, expect, it } from 'vitest';
import { parseTrials } from '../../src/core/trials';

describe('the options on trial', () => {
  it('are off unless the address names them', () => {
    for (const search of ['', '?track=boulevard', '?trial=', '?trial=all', '?trial=SCALE75', '?scale75=1']) expect(parseTrials(search).size, search).toBe(0);
  });
});
