import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultPreferences } from '../../src/core/preferences';
import { keptSaves, loadSave, parseSave, SAVE_VERSION, saveNotice, storeSave } from '../../src/game/save';
import { readSaveFile, saveFiles, writeSaveFile } from '../../src/game/saveFile';

let stored: Map<string, string>;
/** Characters that fit into the store, keys aside. */
let room: number;
const used = () => [...stored.values()].reduce((sum, value) => sum + value.length, 0);
beforeEach(() => {
  stored = new Map();
  room = Infinity;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    removeItem: (key: string) => void stored.delete(key),
    setItem(key: string, value: string) {
      if (used() - (stored.get(key)?.length ?? 0) + value.length > room) throw new Error('full');
      stored.set(key, value);
    },
  });
});

const mine = (credits: number) => parseSave({ version: SAVE_VERSION, credits });
/** As a newer game might write it: with things that this one knows nothing of, spaced its own way. */
const newer = `{ "version": ${SAVE_VERSION + 1},  "credits": 777, "garageBoats": [1, 2] }`;

describe('saves of every version', () => {
  const old: [string, object][] = [
    ['1', { bestScore: 900, config: {} }],
    ['1, with nothing but a car', { config: {} }],
    ...[2, 3].map((version): [string, object] => [String(version), { version, config: {}, bests: { free: 900 }, ghosts: {}, car: {} }]),
    ...[4, 5, 6, 7, 8, 9, SAVE_VERSION].map((version): [string, object] => [String(version), { version, model: 'h7', bests: { free: 900 }, credits: 10, cars: {} }]),
    ['of the benchmark', { reputation: 1000 }],
  ];
  it.each(old)('%s loads, and is not taken for damaged', (_, save) => {
    const text = JSON.stringify(save);
    stored.set('nsr-save', text);
    expect(loadSave()).toEqual(parseSave(save));
    expect(saveNotice()).toBeNull();
    expect(keptSaves()).toEqual([]);
    expect(stored.get('nsr-save')).toBe(text);
    storeSave(loadSave());
    expect(keptSaves()).toEqual([]);
  });

  it('a new player is told nothing, and an exported file still imports', () => {
    expect(loadSave()).toEqual(parseSave({}));
    expect(saveNotice()).toBeNull();
    const files = saveFiles(mine(50), defaultPreferences());
    expect(files.importSave(writeSaveFile(mine(1234), defaultPreferences()))).toBe(true);
    expect(loadSave().credits).toBe(1234);
  });
});

describe('a save that must not be lost', () => {
  const damaged = ['{"version":8,"cred', 'null', '[1]', '"text"', '{"theme":"dark"}', '{"version":"9"}', '{"version":8,"cars":{"h7":{"fitted":{"road":{"toString":1,"valueOf":1}}}}}'];
  it.each(damaged)('%s is copied aside before anything is written over it', (text) => {
    stored.set('nsr-save', text);
    const save = loadSave();
    expect(keptSaves()).toEqual([text]);
    expect(saveNotice()).toBe('restarted');
    storeSave(save);
    expect(stored.get('nsr-save-kept')).toBe(text);
    expect(stored.get('nsr-save')).not.toBe(text);
  });

  it('gives way to the last good copy', () => {
    stored.set('nsr-save', JSON.stringify(mine(4321)));
    loadSave();
    stored.set('nsr-save', 'broken');
    expect(loadSave().credits).toBe(4321);
    expect(saveNotice()).toBe('earlier');
    storeSave(mine(5000));
    stored.set('nsr-save', 'broken again');
    expect(loadSave().credits).toBe(5000);
    expect(keptSaves()).toEqual(['broken', 'broken again']);
  });

  it('of a newer version is used, and kept byte for byte', () => {
    stored.set('nsr-save', newer);
    const save = loadSave();
    expect(save.credits).toBe(777);
    expect(saveNotice()).toBe('newer');
    storeSave(save);
    expect(stored.get('nsr-save-kept')).toBe(newer);
    expect(JSON.parse(stored.get('nsr-save')!)).toMatchObject({ version: SAVE_VERSION, credits: 777 });
  });

  it('written by a newer game in another tab is kept before this one writes', () => {
    const save = loadSave();
    stored.set('nsr-save', newer);
    storeSave(save);
    expect(stored.get('nsr-save-kept')).toBe(newer);
    expect(saveNotice()).toBe('newer');
  });

  it('never takes the place of another kept one while there is room for more', () => {
    for (const text of ['a', 'b', 'a', 'c', 'd']) {
      stored.set('nsr-save', text);
      storeSave(loadSave());
    }
    expect(keptSaves()).toEqual(['a', 'b', 'd']);
  });

  it('comes as a file: the newer one for the newer game, the damaged one as it is', () => {
    stored.set('nsr-save', 'broken');
    loadSave();
    stored.set('nsr-save', newer);
    const [broken, later] = saveFiles(loadSave(), defaultPreferences()).keptSaves();
    expect(broken).toEqual({ kind: 'unreadable', file: 'broken' });
    expect(later!.kind).toBe('newer');
    expect(later!.file).toContain(newer);
    expect(JSON.parse(later!.file)).toMatchObject({ game: 'velox', save: JSON.parse(newer), preferences: {} });
    // This version says no to it, as to any file of a newer one.
    expect(readSaveFile(later!.file)).toBe('This file comes from a newer version of the game.');
  });

  // Once the player has the newer version, what an older page kept is no longer newer.
  it.each([
    ['this version', `{ "version": ${SAVE_VERSION},  "credits": 777 }`],
    ['the first version, which had no number', '{"bestScore":900,"config":{}}'],
  ])('of %s comes as a file that imports', (_, text) => {
    stored.set('nsr-save-kept', text);
    const files = saveFiles(mine(50), defaultPreferences());
    const [kept] = files.keptSaves();
    expect(kept!.kind).toBe('loadable');
    expect(files.importSave(kept!.file)).toBe(true);
    expect(loadSave()).toEqual(parseSave(JSON.parse(text)));
  });

  it('of a newer version that this one cannot even parse is still called newer, and framed', () => {
    const text = `{"version":${SAVE_VERSION + 1},"cars":{"h7":{"fitted":{"road":{"toString":1,"valueOf":1}}}}}`;
    stored.set('nsr-save', text);
    const save = loadSave();
    expect(saveNotice()).toBe('newer');
    const [kept] = saveFiles(save, defaultPreferences()).keptSaves();
    expect(kept!.kind).toBe('newer');
    expect(JSON.parse(kept!.file)).toMatchObject({ game: 'velox', save: { version: SAVE_VERSION + 1 } });
  });
});

describe('a full or closed store', () => {
  it.each([newer, 'broken'])('leaves %s untouched when there is no room for a copy', (text) => {
    stored.set('nsr-save', text);
    room = text.length;
    const save = loadSave();
    expect(saveNotice()).toBe('untouched');
    storeSave(save);
    expect([...stored]).toEqual([['nsr-save', text]]);
    expect(saveFiles(save, defaultPreferences()).importSave(writeSaveFile(mine(1), defaultPreferences()))).toBe(false);
    expect(stored.get('nsr-save')).toBe(text);
  });

  it('gives up the second copy for the save itself', () => {
    storeSave(mine(1));
    room = used();
    storeSave(mine(2));
    expect(loadSave().credits).toBe(2);
    const big = parseSave({ ...mine(3), ghosts: { ringway: { times: Array.from({ length: 200 }, (_, i) => i) } } });
    room = JSON.stringify(big).length;
    storeSave(big);
    expect(loadSave().credits).toBe(3);
    expect(stored.has('nsr-save-good')).toBe(false);
    expect(saveNotice()).toBeNull();
  });

  it('that takes nothing lets the game go on', () => {
    room = 0;
    loadSave();
    expect(() => storeSave(mine(2))).not.toThrow();
    expect(saveNotice()).toBe('unsaved');
  });

  it.each(['its calls throw', 'it cannot even be reached'])('lets the game start when %s', (how) => {
    const refuse = () => {
      throw new Error('blocked');
    };
    if (how === 'its calls throw') vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: refuse });
    expect(loadSave()).toEqual(parseSave({}));
    expect(saveNotice()).toBe('unsaved');
    expect(() => storeSave(mine(2))).not.toThrow();
    expect(keptSaves()).toEqual([]);
    const files = saveFiles(mine(2), defaultPreferences());
    expect(files.keptSaves()).toEqual([]);
    expect(files.importSave(writeSaveFile(mine(1), defaultPreferences()))).toBe(false);
  });
});
