import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCENES } from '../../src/benchmark/plan';
import { memoryStorage, replaceLocalStorage } from '../../src/benchmark/storage';
import { loadPreferences, savePreferences } from '../../src/core/preferences';
import { loading } from '../../src/core/progress';
import { lockOf } from '../../src/game/career/career';
import { EVENTS } from '../../src/game/events';
import { loadSave, storeSave } from '../../src/game/save';

/** What a player has on the device, as the browser holds it: text under names. */
const PLAYED: readonly (readonly [string, string])[] = [
  ['nsr-save', '{"version":8,"credits":1234,"reputation":77,"bests":{"free":9000}}'],
  ['nsr-preferences', '{"version":2,"quality":"low","units":"mph","dynamicResolution":true}'],
  ['nsr-muted', '1'],
  ['nsr-chip-notice', 'Some Chip'],
  ['nsr-save-backup', '{"version":8}'],
  ['nsr-starts', '{"build":"old","places":["city low"]}'],
];

function visit(search: string) {
  const real = memoryStorage();
  for (const [key, value] of PLAYED) real.setItem(key, value);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: real });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('location', { search, pathname: '/', replace: vi.fn() });
  vi.stubGlobal('history', { replaceState: vi.fn() });
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('document', { querySelector: () => null });
  const contents = () => JSON.stringify(Array.from({ length: real.length }, (_, i) => [real.key(i), real.getItem(real.key(i)!)]));
  return { real, contents, before: contents() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (globalThis as { localStorage?: Storage }).localStorage;
});

describe('the saved game of a player who runs the benchmark', () => {
  it('stays byte for byte as it was, whatever the game then writes', async () => {
    const { real, contents, before } = visit('?benchmark');
    vi.resetModules();
    const setup = await import('../../src/benchmark/setup');
    setup.setUp();
    expect(localStorage).not.toBe(real);

    // The game finds a new save and the standard preferences, with every event of the benchmark open.
    const save = loadSave();
    for (const scene of SCENES) expect(lockOf(EVENTS.find((e) => e.id === scene.eventId)!, save)).toBeNull();
    const preferences = loadPreferences();
    expect(preferences).toMatchObject({ quality: 'high', units: 'kmh', dynamicResolution: false, reducedMotion: 'off' });
    expect(setup.page?.carry.results).toEqual([]);

    save.credits = 99;
    storeSave(save);
    savePreferences({ ...preferences, quality: 'ultra' });
    localStorage.setItem('nsr-muted', '0');
    loading.isFirst('new', 'snow high');
    loading.finished();
    localStorage.clear();
    expect(contents()).toBe(before);
  });

  it('is not touched either when the browser will not set it aside: then there is no benchmark', async () => {
    const { contents, before } = visit('?benchmark');
    vi.stubGlobal('window', Object.freeze({}));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.resetModules();
    const setup = await import('../../src/benchmark/setup');
    setup.setUp();
    expect(setup.page).toBeNull();
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/');
    expect(contents()).toBe(before);
  });

  it('tells whether the store could be replaced', () => {
    const store = memoryStorage();
    const scope = {};
    expect(replaceLocalStorage(scope, store)).toBe(true);
    expect((scope as { localStorage: Storage }).localStorage).toBe(store);
    expect(replaceLocalStorage(Object.freeze({}), store)).toBe(false);
  });
});
