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
  expect(first.inspectSave(text)).toMatchObject({ credits: 12_345, reputation: 260, cars: ['H7', 'Rally hatch'] });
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
