import { describe, expect, it } from 'vitest';
import { BLOCKS, cells, compare, comparisonText, trimmedMean, VARIANTS, withinNoise, type Block, type Comparison } from '../../src/benchmark/comparison';
import { readOptions } from '../../src/benchmark/plan';
import type { Machine, SceneResult } from '../../src/benchmark/report';
import { TRIALS } from '../../src/core/trials';

const machine: Machine = {
  version: 'abc1234', chip: 'a chip', browser: 'Chrome 141 on Windows', refresh: 60, window: [1536, 747], pixelRatio: 1.25, scene: [1920, 1080],
};
const options = readOptions('?benchmark=compare');

/** Every block of a scene. `card` says what each takes, by variant and by whether it is the second one. */
const blocks = (card: (variant: string, second: boolean) => number | null, frame = 10): Block[] => {
  const driven = new Set<string>();
  return BLOCKS.map(({ name }) => {
    const second = driven.has(name);
    driven.add(name);
    return { variant: name, card: card(name, second), cardFrames: 100, cpu: 5, intervals: Array.from({ length: 100 }, () => frame), s: 312.5 };
  });
};

describe('the blocks of a comparison', () => {
  it('drives today, every option and all of them, there and back', () => {
    const names = TRIALS.map((t) => t.name);
    expect(VARIANTS.map((v) => v.name)).toEqual(['today', ...names, 'all']);
    expect(VARIANTS.at(-1)!.trials).toEqual(names);
    expect(BLOCKS.map((v) => v.name)).toEqual(['today', ...names, 'all', 'all', ...[...names].reverse(), 'today']);
  });

  it('leaves the slowest hundredth of the frames out of the mean, and nothing from a few', () => {
    expect(trimmedMean([...Array.from({ length: 198 }, () => 4), 900, 1000])).toBe(4);
    expect(trimmedMean([2, 4, 9])).toBe(5);
    // Work done in every second frame counts, which a median would not show.
    expect(trimmedMean(Array.from({ length: 200 }, (_, i) => (i % 2 ? 6 : 8)))).toBeCloseTo(7, 1);
  });

  it('averages the two blocks of a variant and tells how far apart they lie', () => {
    const found = compare(blocks((name, second) => (name === 'today' ? (second ? 8.5 : 8.1) : 6)))!;
    expect(found.rows.map((r) => r.name)).toEqual(VARIANTS.map((v) => v.name));
    expect(found.rows[0]!.value.card).toBeCloseTo(8.3);
    expect(found.rows[0]!.apart.card).toBeCloseTo(0.4);
    expect(found.rows[0]!.value.fps).toBe(100);
    expect(found.sameRoad).toBe(true);
  });

  it('gives nothing for a variant driven only once, and notices blocks that saw another road', () => {
    expect(compare(blocks(() => 8).slice(0, -1))).toBeNull();
    const astray = blocks(() => 8);
    astray[3] = { ...astray[3]!, s: 320 };
    expect(compare(astray)!.sameRoad).toBe(false);
  });
});

describe('noise', () => {
  const row = (card: number, apart = 0, cpu = 5) => ({ name: 'x', value: { card, cpu, fps: 60, low: 50 }, apart: { card: apart, cpu: 0, fps: 0, low: 0 }, frames: [10, 10] });

  it('is the biggest of what today differs from itself, what the variant does, and a small floor', () => {
    expect(withinNoise(row(7.95), row(8), 'card')).toBe(true);
    expect(withinNoise(row(7.5), row(8), 'card')).toBe(false);
    expect(withinNoise(row(7.5), row(8, 0.6), 'card')).toBe(true);
    expect(withinNoise(row(7.5, 0.5), row(8), 'card')).toBe(true);
    expect(withinNoise(row(8, 0, 5.15), row(8), 'cpu')).toBe(true);
    expect(withinNoise(row(8, 0, 5.3), row(8), 'cpu')).toBe(false);
  });

  it('marks a difference within it with ~', () => {
    expect(cells(row(6), row(8))).toEqual(['6.00 (-2.00)', '5.00 (~+0.00)', '60.0 (~+0.0)', '50.0 (~+0.0)']);
    expect(cells(row(8), row(8))[0]).toBe('8.00 (~+0.00)');
  });
});

describe('the text of a comparison', () => {
  const scene = (id: string, comparison: Comparison | null, over: Partial<SceneResult> = {}): SceneResult => ({ id, problem: null, restarted: false, measured: null, comparison, ...over });
  const usual = compare(blocks((name, second) => (name === 'scale75' ? 6 : name === 'today' && second ? 8.2 : 8)))!;

  it('has the header of the benchmark, a row per variant, the noise and the note on clocks', () => {
    const text = comparisonText(machine, options, [scene('city', usual), scene('snow', usual)], false, true);
    expect(text.split('\n')[0]).toBe('Velox comparison, version abc1234');
    expect(text).toContain('Chip: a chip\nChrome 141 on Windows, screen 60 Hz\n');
    expect(text).not.toContain('NOT A STANDARD RUN');
    const city = text.slice(text.indexOf('City (rain, night)'), text.indexOf('Snow (snowfall)')).split('\n');
    expect(city[1]).toMatch(/^ +card ms +processor ms +fps +1% low$/);
    expect(city[2]).toMatch(/^today +8\.10 +5\.00 +100\.0 +100\.0$/);
    expect(city[3]).toMatch(/^scale75 +6\.00 \(-2\.10\) +5\.00 \(~\+0\.00\)/);
    expect(city[4]).toMatch(/^msaa2 +8\.00 \(~-0\.10\)/);
    expect(city[2 + VARIANTS.length]).toMatch(/^noise +0\.20 +0\.00 +0\.0 +0\.0$/);
    expect(text).not.toContain('tied to');
    expect(text.split('\n').at(-1)).toContain('clock may drop');
  });

  it('says that there is no card timer', () => {
    const text = comparisonText(machine, options, [scene('city', compare(blocks(() => null)))], false, true);
    expect(text).toMatch(/\ntoday +- +5\.00/);
    expect(text).toContain('offers no card timer');
  });

  it('keeps long numbers apart', () => {
    const slow = blocks(() => 4040).map((block, i) => ({ ...block, card: 4040 + i * 140 }));
    expect(comparisonText(machine, options, [scene('city', compare(slow))], false, true)).not.toMatch(/\)\d/);
  });

  it('says when the card timed few of the frames', () => {
    const few = blocks(() => 8).map((block) => ({ ...block, cardFrames: 30 }));
    expect(comparisonText(machine, options, [scene('city', compare(few))], false, true)).toContain('less than half of the frames');
  });

  it('says when the frames waited for the screen', () => {
    const text = comparisonText(machine, options, [scene('city', compare(blocks(() => 8, 16.7)))], false, true);
    expect(text).toContain('frames were tied to the 60 Hz screen (today, ');
    expect(text).toContain('fps and 1% low say nothing there');
  });

  it('sees frames that wait for several refreshes of a fast screen', () => {
    for (const steps of [1, 2, 3, 4, 5, 6]) {
      const found = comparisonText({ ...machine, refresh: 240 }, options, [scene('city', compare(blocks(() => 8, (steps * 1000) / 240)))], false, true);
      expect(found).toContain('tied to the 240 Hz screen');
    }
    expect(comparisonText({ ...machine, refresh: 240 }, options, [scene('city', compare(blocks(() => 8, 7 * 1000 / 240)))], false, true)).not.toContain('tied to');
  });

  it('always says which way is better', () => {
    const line = 'Choose by card and processor time (lower is better). fps and 1% low (higher is better) can be limited';
    expect(comparisonText(machine, options, [scene('city', usual)], false, true)).toContain(line);
    expect(comparisonText({ ...machine, refresh: null }, options, [], false, false)).toContain(line);
  });

  it('says what is missing and marks a testing run', () => {
    const text = comparisonText(machine, readOptions('?benchmark=compare&size=320x180&seconds=0.3&settle=0.1'), [scene('city', null, { problem: 'no race' })], true, false);
    expect(text).toContain('City (rain, night)\nnot measured\nnote: no race');
    expect(text).toContain('NOT A STANDARD RUN (320x180, 0.3 s measured after 9 s)');
    expect(text).toContain('0.1 s settling');
    expect(text).toContain('There are no pictures');
    expect(text).toContain('started over');
  });
});
