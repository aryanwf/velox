import { afterEach, describe, expect, it, vi } from 'vitest';
import { routeAddress } from '../../src/core/journey';
import { parseTrials, TRIALS } from '../../src/core/trials';

describe('the options on trial', () => {
  it('are off unless the address names them', () => {
    for (const search of ['', '?track=boulevard', '?trial=', '?trial=all', '?trial=SCALE75', '?scale75=1']) expect(parseTrials(search).size, search).toBe(0);
  });

  it('are read from a list, in one order, without what is unknown', () => {
    expect([...parseTrials('?trial=probe2,nothing,scale75,probe2')]).toEqual(['scale75', 'probe2']);
    expect([...parseTrials('?trial=scale75%2Cmsaa2')]).toEqual(['scale75', 'msaa2']);
    expect([...parseTrials(`?trial=${TRIALS.map((t) => t.name).join(',')}`)]).toEqual(TRIALS.map((t) => t.name));
  });
});

describe('going to another route', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the options on trial', () => {
    vi.stubGlobal('location', { pathname: '/', search: '?track=boulevard&trial=scale75,msaa2' });
    const address = routeAddress('whitepine', 'snowfall');
    expect([...parseTrials(address.slice(1))]).toEqual(['scale75', 'msaa2']);
  });
});
