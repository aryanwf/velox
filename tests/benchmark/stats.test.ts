import { describe, expect, it } from 'vitest';
import { averageFps, lowFps, percentile, refreshCapped, spread } from '../../src/benchmark/stats';

describe('the arithmetic of the benchmark', () => {
  it('takes the median and the 95 % of values in any order', () => {
    expect(spread([30, 10, 20])).toEqual({ median: 20, p95: 29 });
    expect(spread([4, 1, 3, 2]).median).toBe(2.5);
    expect(spread(Array.from({ length: 101 }, (_, i) => 100 - i)).p95).toBe(95);
    expect(percentile([], 0.5)).toBe(0);
    expect(percentile([7], 0.95)).toBe(7);
  });

  it('averages the frame rate over the time taken, not over single rates', () => {
    expect(averageFps([10, 30])).toBe(50);
    expect(averageFps([])).toBe(0);
  });

  it('takes the 1 % low from the slowest hundredth of the frames, at least one', () => {
    expect(lowFps([10, 10, 40, 10])).toBe(25);
    // 250 frames: the two slowest.
    expect(lowFps([...Array.from({ length: 248 }, () => 10), 30, 50])).toBe(25);
    expect(lowFps([])).toBe(0);
  });

  it('notices frames that come exactly as fast as the screen shows them', () => {
    expect(refreshCapped(16.7, 60)).toBe(true);
    expect(refreshCapped(6.94, 144)).toBe(true);
    expect(refreshCapped(17.4, 60)).toBe(true);
    expect(refreshCapped(20, 60)).toBe(false);
    expect(refreshCapped(33.3, 60)).toBe(false);
    expect(refreshCapped(5, 60)).toBe(false);
    expect(refreshCapped(16.7, null)).toBe(false);
  });
});
