import { beforeEach, expect, test, vi } from 'vitest';
import { defaultPreferences } from '../../src/core/preferences';
import { loadSave, parseSave, SAVE_VERSION, storeSave } from '../../src/game/save';
import { readSaveFile, saveFiles, writeSaveFile } from '../../src/game/saveFile';

let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) });
});

const rich = () => parseSave({ version: SAVE_VERSION, credits: 12_345, reputation: 260, cars: { hatch: { owned: ['engine:street'], fitted: { engine: 'street' } } }, bests: { 'lantern-cup': 230.5 }, ghosts: { ringway: { samples: [1, 2.5, -3] } } });

test('a file brings back everything that was written to it', () => {
  const preferences = { ...defaultPreferences(), units: 'mph' as const };
  const text = writeSaveFile(rich(), preferences);
  expect(readSaveFile(text)).toMatchObject({ save: rich(), preferences });
  expect(text).toContain('[ 1, 2.5, -3 ]');
});

test('anything that is not a saved game is refused with a reason', () => {
  const file = JSON.parse(writeSaveFile(rich(), defaultPreferences())) as { save: { version: number } };
  file.save.version = SAVE_VERSION + 1;
  for (const text of ['', '{"credits": 5}', '[]', 'null', JSON.stringify(file)]) expect(typeof readSaveFile(text)).toBe('string');
});

test('loading keeps a backup, and restoring it can be undone', () => {
  const mine = parseSave({ version: SAVE_VERSION, credits: 50 });
  storeSave(mine);
  const text = writeSaveFile(rich(), defaultPreferences());
  const first = saveFiles(mine, defaultPreferences());
  expect(first.inspectBackup()).toBeNull();
  expect(first.inspectSave(text)).toMatchObject({ credits: 12_345, reputation: 260, cars: ['Tessark 31', 'Rally hatch'] });
  expect(loadSave().credits).toBe(50);
  expect(first.importSave(text)).toBe(true);
  expect(loadSave()).toEqual(rich());
  // What the page does after its reload.
  const second = saveFiles(loadSave(), defaultPreferences());
  expect(second.inspectBackup()!.credits).toBe(50);
  expect(second.restoreBackup()).toBe(true);
  expect(loadSave().credits).toBe(50);
  expect(second.inspectBackup()!.credits).toBe(12_345);
});

test('a browser that refuses changes nothing', () => {
  const mine = parseSave({ version: SAVE_VERSION, credits: 50 });
  storeSave(mine);
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem() { throw new Error('full'); } });
  expect(saveFiles(mine, defaultPreferences()).importSave(writeSaveFile(rich(), defaultPreferences()))).toBe(false);
  expect(loadSave().credits).toBe(50);
});

test('a browser that gives up halfway loses neither the present save nor the backup', () => {
  const mine = parseSave({ version: SAVE_VERSION, credits: 50 });
  storeSave(mine);
  const files = saveFiles(mine, defaultPreferences());
  const big = parseSave({ version: SAVE_VERSION, credits: 99, ghosts: { ringway: { samples: Array.from({ length: 400 }, (_, i) => i) } } });
  let room = Infinity;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    removeItem: (key: string) => void stored.delete(key),
    setItem(key: string, value: string) {
      if (key === 'nsr-save' && value.length > room) throw new Error('full');
      stored.set(key, value);
    },
  });
  room = 1500;
  expect(files.importSave(writeSaveFile(big, defaultPreferences()))).toBe(false);
  expect(loadSave().credits).toBe(50);
  expect(files.inspectBackup()).toBeNull();

  room = Infinity;
  expect(files.importSave(writeSaveFile(big, defaultPreferences()))).toBe(true);
  // Now the big one is in use and the small one in the backup; swap them, and fail on the way back.
  const next = saveFiles(loadSave(), defaultPreferences());
  expect(next.restoreBackup()).toBe(true);
  room = 1500;
  const last = saveFiles(loadSave(), defaultPreferences());
  expect(last.restoreBackup()).toBe(false);
  expect(loadSave().credits).toBe(50);
  expect(last.inspectBackup()!.credits).toBe(99);
});

test('damaged and foreign files never touch the present save or the backup', () => {
  const mine = parseSave({ version: SAVE_VERSION, credits: 50 });
  storeSave(mine);
  const files = saveFiles(mine, defaultPreferences());
  const good = writeSaveFile(rich(), defaultPreferences());
  const before = JSON.stringify([...stored]);
  const cut = [1, 40, good.length >> 1, good.length - 3].map((n) => good.slice(0, n));
  const foreign = ['{"game":"other","save":{"version":6}}', good.replace('neon-street-racer', 'neon'), '{"game":"neon-street-racer"}', '{"game":"neon-street-racer","save":[]}', '{"game":"neon-street-racer","save":{"version":"6"}}', '\u0000\u0001PK'];
  for (const text of [...cut, ...foreign]) {
    expect(typeof files.inspectSave(text), text.slice(0, 40)).toBe('string');
    expect(files.importSave(text)).toBe(false);
  }
  expect(JSON.stringify([...stored])).toBe(before);
});

/** A save from before version 8, when a new player had 4,000 credits. */
const early = (credits: number) => ({ version: 7, credits, reputation: 260 });

test('a new player starts with 50,000 credits, and gets no more on the next visit', () => {
  expect(loadSave().credits).toBe(50_000);
  storeSave(loadSave());
  expect(loadSave().credits).toBe(50_000);
});

test('an older save gets the difference exactly once', () => {
  stored.set('nsr-save', JSON.stringify(early(123)));
  // Nothing stored yet: every visit works it out from the old save again.
  expect(loadSave().credits).toBe(46_123);
  expect(loadSave().credits).toBe(46_123);
  // Two tabs opened before either of them stored anything.
  const [one, two] = [loadSave(), loadSave()];
  storeSave(one);
  storeSave(two);
  expect(loadSave().credits).toBe(46_123);
  storeSave(loadSave());
  expect(loadSave().credits).toBe(46_123);
});

test('saves of every earlier version get it, damaged ones end up with the starting credits', () => {
  for (const version of [undefined, 1, 3, 4, 6, 7]) expect(parseSave({ version, credits: 10 }).credits, `version ${version}`).toBe(46_010);
  expect(parseSave({ version: 7, credits: 0 }).credits).toBe(46_000);
  // Version 1 had no credits at all.
  expect(parseSave({ bestScore: 900 }).credits).toBe(50_000);
  for (const credits of ['lots', -4, null, Number.NaN]) expect(parseSave({ version: 7, credits }).credits, String(credits)).toBe(50_000);
});

test('loading an exported file adds it to an old one only, and only once', () => {
  const file = (save: object) => JSON.stringify({ game: 'neon-street-racer', save });
  const preferences = defaultPreferences();
  const files = () => saveFiles(loadSave(), preferences);
  expect(files().inspectSave(file(early(5000)))).toMatchObject({ credits: 51_000 });
  expect(files().importSave(file(early(5000)))).toBe(true);
  expect(files().importSave(file(early(5000)))).toBe(true);
  expect(loadSave().credits).toBe(51_000);
  const exported = files().exportSave();
  expect(files().importSave(exported)).toBe(true);
  expect(loadSave().credits).toBe(51_000);
  // The backup is the save from before the last load.
  expect(files().restoreBackup()).toBe(true);
  expect(loadSave().credits).toBe(51_000);
});
