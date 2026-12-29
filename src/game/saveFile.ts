import { loadPreferences, parsePreferences, savePreferences, toSave, type Preferences } from '../core/preferences';
import type { KeptSave, SaveSummary, UiActions } from '../core/ui';
import { CARS } from './car/cars';
import { keptKind, keptSaves, loadSave, parseSave, SAVE_VERSION, storeSave, type Save } from './save';

/** What was there before the last file was loaded, as the text of such a file. */
const BACKUP = 'nsr-backup';
const GAME = 'velox';
/** The name the game had before. Its files, and the backups it left in browsers, still load. */
const FORMER_GAME = 'neon-street-racer';

interface Contents {
  readonly save: Save;
  readonly preferences: Preferences;
  readonly saved: string | null;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Everything the player has, as text. A list of numbers, such as a ghost, stays on one line. */
export function writeSaveFile(save: Save, preferences: Preferences, now = new Date()): string {
  const text = JSON.stringify({ game: GAME, saved: now.toISOString(), save, preferences }, null, 2);
  return `${text.replace(/\[[^[\]{}]*\]/g, (list) => list.replace(/\n\s*/g, ' '))}\n`;
}

/**
 * The contents of a file, or a sentence on why it cannot be used. `here` are the preferences of this browser: what the file
 * says nothing about, the frame rate display and automatic quality, stays as it is in them.
 */
export function readSaveFile(text: string, here?: Preferences): Contents | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return 'This file is damaged, or not a saved game.';
  }
  // The parser turns anything into a valid save, so that it is one has to be settled first.
  if (!isObject(raw) || (raw['game'] !== GAME && raw['game'] !== FORMER_GAME) || !isObject(raw['save']) || typeof raw['save']['version'] !== 'number') return 'This is not a saved game of Velox.';
  if (raw['save']['version'] > SAVE_VERSION) return 'This file comes from a newer version of the game.';
  const date = typeof raw['saved'] === 'string' && !Number.isNaN(Date.parse(raw['saved'])) ? raw['saved'] : null;
  let preferences = parsePreferences(raw['preferences'], here?.frameRate);
  // A file from before automatic quality that holds no chosen one.
  if (here?.qualityAuto && !preferences.qualityChosen && !(isObject(raw['preferences']) && 'qualityAuto' in raw['preferences'])) {
    preferences = { ...preferences, qualityAuto: true, quality: 'high' };
  }
  return { save: parseSave(raw['save']), preferences, saved: date };
}

/**
 * A text that was put aside, as a file. A saved game goes into the frame of a save file untouched, so that a version of
 * the game that knows it can load it; only what cannot be read goes as it is.
 */
function keptFile(text: string, preferences: Preferences): KeptSave {
  const kind = keptKind(text);
  if (kind === 'unreadable') return { kind, file: text };
  const raw = JSON.parse(text) as object;
  // The first saves had no version, and a file needs one.
  const save = 'version' in raw ? text : JSON.stringify({ version: 1, ...raw });
  return { kind, file: `{\n  "game": "${GAME}",\n  "preferences": ${JSON.stringify(preferences)},\n  "save": ${save}\n}\n` };
}

const summaryOf = ({ save, saved }: Contents): SaveSummary => ({
  saved,
  credits: save.credits,
  reputation: save.reputation,
  cars: CARS.filter((c) => save.cars[c.model]).map((c) => c.name),
});

/** Replaces what this browser remembers. False when the browser refuses; everything is as before then. */
function replace({ save, preferences }: Contents, before: string): boolean {
  let backup: string | null;
  try {
    backup = localStorage.getItem(BACKUP);
    localStorage.setItem(BACKUP, before);
  } catch {
    return false;
  }
  const old = { save: loadSave(), preferences: loadPreferences() };
  storeSave(save);
  savePreferences(preferences);
  if (JSON.stringify(loadSave()) === JSON.stringify(save) && JSON.stringify(loadPreferences()) === JSON.stringify(preferences)) return true;
  // The older backup first: it may be the very save that was to be restored.
  try {
    if (backup === null) localStorage.removeItem(BACKUP);
    else localStorage.setItem(BACKUP, backup);
  } catch {
    // It fitted before, so this does not happen.
  }
  storeSave(old.save);
  savePreferences(old.preferences);
  return false;
}

function readBackup(here?: Preferences): Contents | null {
  try {
    const found = readSaveFile(localStorage.getItem(BACKUP) ?? '', here);
    return typeof found === 'string' ? null : found;
  } catch {
    return null;
  }
}

/** `save` and `preferences` are the ones the running game works with. After a change the page has to reload. */
export function saveFiles(save: Save, preferences: Preferences): Required<Pick<UiActions, 'exportSave' | 'inspectSave' | 'importSave' | 'inspectBackup' | 'restoreBackup' | 'keptSaves'>> {
  const now = () => writeSaveFile(save, toSave(preferences));
  return {
    exportSave: now,
    inspectSave(text) {
      const found = readSaveFile(text);
      return typeof found === 'string' ? found : summaryOf(found);
    },
    importSave(text) {
      const found = readSaveFile(text, preferences);
      return typeof found !== 'string' && replace(found, now());
    },
    inspectBackup() {
      const found = readBackup();
      return found && summaryOf(found);
    },
    // The present save becomes the backup, so that this can be undone as well.
    restoreBackup() {
      const found = readBackup(preferences);
      return found !== null && replace(found, now());
    },
    keptSaves: () => keptSaves().map((text) => keptFile(text, toSave(preferences))),
  };
}
