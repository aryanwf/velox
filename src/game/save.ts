import { parseVehicleConfig, type VehicleConfig } from '../core/vehicleConfig';

const STORE = 'nsr-save';
export const SAVE_VERSION = 2;

/** Everything Gameplay remembers in this browser. */
export interface Save {
  version: typeof SAVE_VERSION;
  config: VehicleConfig;
  /** Best headline per mode, in the unit of that mode. */
  bests: Record<string, number>;
  /** Best laps by track, checked against the track when they are used. */
  ghosts: Record<string, unknown>;
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const numbers = (value: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(record(value)).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])));

/** Turns anything, such as an older or damaged save, into a valid one. */
export function parseSave(input: unknown): Save {
  const raw = record(input);
  const bests = numbers(raw['bests']);
  // Version 1 knew only free run.
  if (typeof raw['bestScore'] === 'number' && raw['bestScore'] > 0) bests['free'] ??= raw['bestScore'];
  return { version: SAVE_VERSION, config: parseVehicleConfig(raw['config']), bests, ghosts: { ...record(raw['ghosts']) } };
}

export function loadSave(): Save {
  try {
    return parseSave(JSON.parse(localStorage.getItem(STORE) ?? '{}'));
  } catch {
    return parseSave({});
  }
}

export function storeSave(save: Save): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(save));
  } catch {
    // Private windows may refuse storage; progress then lasts until the page closes.
  }
}
