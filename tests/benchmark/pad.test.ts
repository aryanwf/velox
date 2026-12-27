import { afterEach, describe, expect, it, vi } from 'vitest';
import { padPresses } from '../../src/benchmark/screen';

afterEach(() => vi.unstubAllGlobals());

describe('the controller during the benchmark', () => {
  it('counts a button once, when it goes down', () => {
    let held: number[] = [];
    const pad = { connected: true, mapping: 'standard', get buttons() { return Array.from({ length: 17 }, (_, i) => ({ value: held.includes(i) ? 1 : 0 })); } };
    vi.stubGlobal('navigator', { getGamepads: () => [null, pad] });
    const presses = padPresses();
    expect(presses()).toEqual([]);
    held = [9];
    expect(presses()).toEqual([9]);
    expect(presses()).toEqual([]);
    held = [1, 9];
    expect(presses()).toEqual([1]);
    held = [];
    expect(presses()).toEqual([]);
  });

  it('is quiet without one', () => {
    vi.stubGlobal('navigator', { getGamepads: () => [null] });
    expect(padPresses()()).toEqual([]);
  });
});
