import { afterEach, describe, expect, it, vi } from 'vitest';
import { routeAddress } from '../../src/core/journey';
import { parseTrials, TRIALS } from '../../src/core/trials';
import { TRIAL_SCALE } from '../../src/render/quality';
import { RESOLUTION_STEPS, ResolutionGovernor } from '../../src/render/resolution';
import { frameTime, run } from './machine';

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

/** As render does it with `scale75`: the lower of the two shares, not one on top of the other. */
function limited() {
  const governor = new ResolutionGovernor();
  return { governor, get scale() { return Math.min(TRIAL_SCALE, governor.scale); }, frame: (ms: number) => governor.frame(ms) };
}

describe('automatic resolution over a scene already drawn smaller', () => {
  it('keeps the lowest step where it was', () => {
    expect(Math.min(TRIAL_SCALE, RESOLUTION_STEPS.at(-1)!)).toBe(RESOLUTION_STEPS.at(-1));
  });

  it('goes on past the steps that change nothing, to one that reaches 60 fps', () => {
    // Too slow at 75 %, with room below.
    for (const card of [22, 24, 26]) {
      const machine = { card };
      const scaled = limited();
      run(scaled, 120, machine);
      const expected = [TRIAL_SCALE, 0.65, 0.56].find((scale) => frameTime(machine, scale) <= 17.6)!;
      expect(scaled.scale, `${card} ms`).toBe(expected);
    }
  });

  it('stays at 75 % on a fast card and where the processor is the limit', () => {
    for (const machine of [{ card: 12 }, { card: 10, processor: 28 }]) {
      const scaled = limited();
      run(scaled, 300, machine);
      expect(scaled.scale).toBe(TRIAL_SCALE);
    }
  });

  it('gives the sharpness back when the picture gets cheaper', () => {
    const scaled = limited();
    run(scaled, 120, { card: 45 });
    run(scaled, 600, { card: 12 });
    expect(scaled.scale).toBe(TRIAL_SCALE);
    expect(scaled.governor.scale).toBe(1);
  });
});
