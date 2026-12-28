import { describe, expect, it } from 'vitest';
import { DIFFICULTY, fresh, isStandard, keepCarry, readOptions, sceneAddress, SCENES, startAddress, takeCarry, type Carry } from '../../src/benchmark/plan';
import { memoryStorage } from '../../src/benchmark/storage';
import { MAP_OFFERS } from '../../src/core/maps';
import { TRACKS } from '../../src/core/tracks';
import { DIFFICULTIES, EVENTS } from '../../src/game/events';

const options = readOptions('?benchmark');
const machine = { version: 'abc', chip: 'a chip', browser: 'a browser', refresh: 60, window: [800, 600], pixelRatio: 1, scene: [1920, 1080] } as const;
const after = (ids: string[]): Carry => ({ results: ids.map((id) => ({ id, problem: null, restarted: false, measured: null })), machine, restarted: false, startedOver: false });

describe('the route of the benchmark', () => {
  it('drives events that exist, on maps in conditions they can show', () => {
    for (const scene of SCENES) {
      expect(EVENTS.find((e) => e.id === scene.eventId)).toMatchObject({ trackId: scene.trackId, modeId: 'race' });
      const map = MAP_OFFERS.find((m) => m.id === TRACKS[scene.trackId]!.map)!;
      expect(map.conditions.map((c) => c.id)).toContain(scene.condition);
      if (scene.time === null) expect(map.times).toBeUndefined();
      else expect(map.times!.map((t) => t.id)).toContain(scene.time);
    }
    expect(DIFFICULTIES.map((d) => d.id)).toContain(DIFFICULTY);
  });

  it('is 1920x1080 at high quality whatever else the address says', () => {
    expect(options).toEqual({ quality: 'high', width: 1920, height: 1080, warmup: 6, seconds: 20, compare: false, settle: 0, trials: [] });
    expect(readOptions('?benchmark&size=huge&seconds=x&warmup=&quality=best')).toEqual(options);
    expect(isStandard(readOptions('?benchmark&quality=low'))).toBe(true);
    expect(isStandard(readOptions('?benchmark&size=320x180'))).toBe(false);
    expect(isStandard(readOptions('?benchmark&seconds=3'))).toBe(false);
    expect(isStandard(readOptions('?benchmark&warmup=1'))).toBe(false);
  });

  it('keeps a size for testing within what can be drawn', () => {
    expect(readOptions('?benchmark&size=1x1')).toMatchObject({ width: 64, height: 36 });
    expect(readOptions('?benchmark&size=99999x99999')).toMatchObject({ width: 3840, height: 2160 });
    expect(readOptions('?benchmark&size=320x180')).toMatchObject({ width: 320, height: 180 });
  });

  it('knows a comparison, with times of its own', () => {
    const comparison = readOptions('?benchmark=compare');
    expect(comparison).toMatchObject({ compare: true, width: 1920, height: 1080, warmup: 9, seconds: 6, settle: 1, trials: [] });
    expect(isStandard(comparison)).toBe(true);
    expect(isStandard(readOptions('?benchmark=compare&settle=0.1'))).toBe(false);
    expect(isStandard(readOptions('?benchmark=compare&seconds=20'))).toBe(false);
    expect(startAddress('/', comparison)).toBe('/?benchmark=compare');
    const test = readOptions('?benchmark=compare&size=320x180&seconds=0.3&warmup=4&settle=0.1');
    expect(readOptions(sceneAddress('/', test, SCENES[1]!).slice(1))).toEqual(test);
    // It chooses the options on trial itself.
    expect(readOptions('?benchmark=compare&trial=msaa2').trials).toEqual([]);
  });

  it('keeps the options on trial of a normal run from scene to scene', () => {
    const trial = readOptions('?benchmark&trial=probe2,scale75,x');
    expect(trial.trials).toEqual(['scale75', 'probe2']);
    expect(sceneAddress('/', trial, SCENES[0]!)).toContain('&trial=scale75,probe2&track=boulevard');
    expect(readOptions(sceneAddress('/', trial, SCENES[0]!).slice(1))).toEqual(trial);
  });

  it('writes addresses that read back the same', () => {
    expect(startAddress('/', options)).toBe('/?benchmark');
    expect(sceneAddress('/', options, SCENES[0]!)).toBe('/?benchmark&track=boulevard&weather=rain&time=night');
    const test = readOptions('?benchmark&quality=low&size=320x180&seconds=3&warmup=1');
    expect(readOptions(sceneAddress('/', test, SCENES[1]!).slice(1))).toEqual(test);
  });
});

describe('what goes from one scene to the next', () => {
  const store = memoryStorage();
  const storage = () => store;
  const take = (version = 'abc', now = 2000, with_ = options) => takeCarry(storage, with_, version, now);

  it('is there once, on the page that the benchmark asked for', () => {
    expect(keepCarry(storage, after(['city']), options, 'abc', 1000)).toBe(true);
    expect(take()).toEqual(after(['city']));
    // A reload by the player starts over.
    expect(take()).toEqual(fresh());
  });

  it('lasts through a slow load, and says so when it was too old after all', () => {
    keepCarry(storage, after(['city']), options, 'abc', 1000);
    expect(take('abc', 1000 + 29 * 60_000)).toEqual(after(['city']));
    keepCarry(storage, after(['city']), options, 'abc', 1000);
    const over = take('abc', 1000 + 31 * 60_000);
    expect(over).toEqual({ ...fresh(), startedOver: true });
    // And goes on saying so to the end of the run.
    keepCarry(storage, { ...after(['city']), startedOver: true }, options, 'abc', 1000);
    expect(take().startedOver).toBe(true);
  });

  it('is not used when of another version or for another kind of run', () => {
    for (const read of [() => take('def'), () => take('abc', 2000, readOptions('?benchmark&quality=low'))]) {
      keepCarry(storage, after(['city']), options, 'abc', 1000);
      expect(read()).toEqual(fresh());
      expect(store.length).toBe(0);
    }
  });

  it('is not used when broken', () => {
    const whole = { ...after(['city']), version: 'abc', options: 'benchmark', at: 1000 };
    for (const broken of ['{', 'null', '7', '"x"', '{}', ...[
      { ...whole, results: 'none' }, { ...whole, results: [null] }, { ...whole, results: [{ id: 'snow' }] },
      { ...whole, results: after(['city', 'snow', 'motorway']).results }, { ...whole, machine: null }, { ...whole, at: 'now' },
    ].map((value) => JSON.stringify(value))]) {
      store.setItem('nsr-benchmark', broken);
      expect(take()).toEqual(fresh());
    }
    store.setItem('nsr-benchmark', JSON.stringify(whole));
    expect(take()).toEqual(after(['city']));
  });

  it('says so when the browser keeps nothing', () => {
    const none = () => {
      throw new Error('refused');
    };
    expect(keepCarry(none, after(['city']), options, 'abc', 1000)).toBe(false);
    expect(takeCarry(none, options, 'abc', 1000)).toEqual(fresh());
  });
});
