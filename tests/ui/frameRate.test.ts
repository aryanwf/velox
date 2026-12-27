import { describe, expect, it } from 'vitest';
import { defaultKeys, defaultPreferences, parsePreferences } from '../../src/core/preferences';
import { readSaveFile, writeSaveFile } from '../../src/game/saveFile';
import { loadSave } from '../../src/game/save';
import { bindKey } from '../../src/ui/bindings';
import { FrameMeter, type FrameRate } from '../../src/ui/frameMeter';
import { frameRateAfter, sizeText } from '../../src/ui/frameRate';

/** A meter and a clock: `run` draws a picture after each of the intervals and returns what was published. */
function meter() {
  const m = new FrameMeter();
  let now = 1000;
  m.add(now);
  return {
    m,
    run(...intervals: number[]) {
      const published: (FrameRate & { at: number })[] = [];
      for (const interval of intervals) {
        now += interval;
        const values = m.add(now);
        if (values) published.push({ ...values, at: now });
      }
      return published;
    },
  };
}

const times = (n: number, interval: number): number[] => new Array<number>(n).fill(interval);

describe('FrameMeter', () => {
  it('averages the last half second', () => {
    const { run } = meter();
    expect(run(...times(24, 20))).toEqual([]);
    expect(run(20)).toMatchObject([{ fps: 50, ms: 20, low: 50 }]);
    // The half second before has no part in the next one.
    expect(run(...times(50, 10))[0]).toMatchObject({ fps: 100, ms: 10 });
  });

  it('publishes at most twice a second', () => {
    const published = meter().run(...times(1000, 1000 / 144));
    expect(published.length).toBeGreaterThan(10);
    published.slice(1).forEach((p, i) => expect(p.at - published[i]!.at).toBeGreaterThanOrEqual(499.999));
  });

  it('takes the slowest 1 % for the low', () => {
    const { run } = meter();
    // 242 pictures: the two slowest are 40 and 60 ms, so 50 ms on average.
    expect(run(40, 60, ...times(240, 10)).at(-1)!.low).toBeCloseTo(20);
    // 342 pictures: now three are counted, one of them of 10 ms.
    expect(run(...times(100, 10)).at(-1)!.low).toBeCloseTo(3000 / 110);
  });

  it('takes at least one picture for the low', () => {
    expect(meter().run(100, ...times(40, 10))[0]!.low).toBeCloseTo(10);
  });

  it('forgets after ten seconds', () => {
    const { run } = meter();
    run(200, ...times(500, 10));
    // 9.8 s later the slow picture is still counted, with the 1 % around it: a little later it is not.
    expect(run(...times(450, 10)).at(-1)!.low).toBeLessThan(90);
    expect(run(...times(100, 10)).at(-1)!.low).toBeCloseTo(100);
  });

  it('keeps counting when there are more pictures than room', () => {
    const { run } = meter();
    run(500, ...times(5000, 1));
    const published = run(...times(20_000, 1));
    expect(published.at(-1)).toMatchObject({ fps: 1000, ms: 1, low: 1000 });
  });

  it('leaves out pauses, but not hitches', () => {
    const { m, run } = meter();
    expect(run(1001, 5000, ...times(50, 10))[0]).toMatchObject({ fps: 100, low: 100 });
    // As after a hidden tab: the time up to the first picture does not count, however short.
    m.skip();
    expect(run(900, ...times(50, 10))[0]).toMatchObject({ fps: 100, low: 100 });
    expect(run(900, ...times(50, 10))[0]!.low).toBeLessThan(10);
  });

  it('starts anew after a reset', () => {
    const { m, run } = meter();
    run(900, ...times(30, 10));
    m.reset();
    expect(run(900, ...times(49, 10))).toEqual([]);
    expect(run(10)[0]).toMatchObject({ fps: 100, low: 100 });
  });
});

describe('the frame rate preference', () => {
  it('is off unless chosen', () => {
    expect(defaultPreferences().frameRate).toBe('off');
    const { frameRate: _, ...old } = defaultPreferences();
    expect(parsePreferences(JSON.parse(JSON.stringify(old))).frameRate).toBe('off');
    expect(parsePreferences({ frameRate: 'long' }).frameRate).toBe('long');
    for (const bad of ['on', 1, true, null, {}]) expect(parsePreferences({ version: 2, frameRate: bad }).frameRate).toBe('off');
  });

  it('travels with a saved game', () => {
    const p = { ...defaultPreferences(), frameRate: 'short' as const };
    const read = readSaveFile(writeSaveFile(loadSave(), p));
    expect(typeof read === 'string' ? read : read.preferences.frameRate).toBe('short');
  });
});

describe('the frame rate key', () => {
  const press = { code: 'KeyI', repeat: false, ctrlKey: false, metaKey: false, altKey: false };

  it('steps through off, short and long', () => {
    const { frameRate: keys } = defaultKeys();
    expect(keys).toEqual(['KeyI']);
    expect(frameRateAfter('off', press, keys)).toBe('short');
    expect(frameRateAfter('short', press, keys)).toBe('long');
    expect(frameRateAfter('long', press, keys)).toBe('off');
  });

  it('leaves other presses alone', () => {
    for (const other of [{ code: 'KeyO' }, { repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(frameRateAfter('off', { ...press, ...other }, ['KeyI'])).toBeNull();
    }
    expect(frameRateAfter('off', press, [])).toBeNull();
  });

  it('can be changed like any other', () => {
    const keys = defaultKeys();
    expect(bindKey(keys, 'frameRate', 0, 'KeyO')).toBeNull();
    expect(frameRateAfter('off', { ...press, code: 'KeyO' }, keys.frameRate)).toBe('short');
    expect(frameRateAfter('off', press, keys.frameRate)).toBeNull();
  });

  it('gives way to a control that wants its key as a spare', () => {
    const keys = defaultKeys();
    expect(bindKey(keys, 'handbrake', 1, 'KeyI')).toBeNull();
    expect(keys.handbrake).toEqual(['Space', 'KeyI']);
    expect(keys.frameRate).toEqual([]);
  });

  it('does not take I from a player who uses it for something else', () => {
    const p = defaultPreferences();
    p.keys.boost = ['ShiftLeft', 'KeyI'];
    const { frameRate: _, ...keys } = p.keys;
    const loaded = parsePreferences(JSON.parse(JSON.stringify({ ...p, keys })));
    expect(loaded.keys.boost).toEqual(['ShiftLeft', 'KeyI']);
    expect(loaded.keys.frameRate).toEqual([]);
  });
});

it('names the drawn size, its share of the full one and the chip', () => {
  expect(sizeText({ x: 1440, y: 810 }, { width: 1920, height: 1080 }, 'Some Chip 9')).toBe('1440×810 · 75 % of 1920×1080 · Some Chip 9');
  expect(sizeText({ x: 800, y: 450 }, { width: 800, height: 450 }, '')).toBe('800×450 · 100 % of 800×450');
});
