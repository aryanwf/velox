import { describe, expect, it } from 'vitest';
import { averageFps, fasterThanRefresh, lowFps, percentile, refreshSteps, spread } from '../../src/benchmark/stats';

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

  it('notices frames that are tied to the refreshes of the screen', () => {
    expect(refreshSteps(16.7, 60)).toBe(1);
    expect(refreshSteps(6.94, 144)).toBe(1);
    expect(refreshSteps(17.4, 60)).toBe(1);
    expect(refreshSteps(33.3, 60)).toBe(2);
    expect(refreshSteps(50, 60)).toBe(3);
    expect(refreshSteps(20.8, 144)).toBe(3);
    for (const free of [5, 20, 28, 40, 66.7, 560]) expect(refreshSteps(free, 60)).toBeNull();
    expect(refreshSteps(16.7, null)).toBeNull();
  });

  it('knows a screen without a fixed rate by frames that outrun it', () => {
    const frames = (fast: number, ms: number) => Array.from({ length: 100 }, (_, i) => (i < fast ? ms : 16.7));
    expect(fasterThanRefresh(frames(100, 8), 60)).toBe(true);
    expect(fasterThanRefresh(frames(30, 10), 60)).toBe(true);
    // A few uneven frames, or slow ones, say nothing.
    expect(fasterThanRefresh(frames(10, 8), 60)).toBe(false);
    expect(fasterThanRefresh(frames(100, 16.2), 60)).toBe(false);
    expect(fasterThanRefresh(frames(100, 33.3), 60)).toBe(false);
    expect(fasterThanRefresh(frames(100, 8), null)).toBe(false);
    expect(fasterThanRefresh([], 60)).toBe(false);
  });
});
