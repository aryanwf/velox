import { parseVehicleConfig, type VehicleConfig } from '../core/vehicleConfig';

const STORE = 'nsr-save';
export const SAVE_VERSION = 3;
/** Enough for a first kit or two. */
const STARTING_CREDITS = 4000;

/** What has been done to a car. */
export interface CarSave {
  /** Bought kits, as 'track:kit'. */
  owned: string[];
  /** Fitted kit by track. */
  fitted: Record<string, string>;
  /** Settings that differ from stock, by id. */
  tuning: Record<string, number>;
}

/** Everything Gameplay remembers in this browser. */
export interface Save {
  version: typeof SAVE_VERSION;
  config: VehicleConfig;
  /** Best headline per mode, in the unit of that mode. */
  bests: Record<string, number>;
  /** Best laps by track, checked against the track when they are used. */
  ghosts: Record<string, unknown>;
  credits: number;
  reputation: number;
  /** Bought body parts, as 'slot:part'. */
  parts: string[];
  car: CarSave;
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const numbers = (value: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(record(value)).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])));

const words = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string'))] : []);
const count = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : fallback);

/** Turns anything, such as an older or damaged save, into a valid one. */
export function parseSave(input: unknown): Save {
  const raw = record(input);
  const bests = numbers(raw['bests']);
  // Version 1 knew only free run.
  if (typeof raw['bestScore'] === 'number' && raw['bestScore'] > 0) bests['free'] ??= raw['bestScore'];
  const car = record(raw['car']);
  const owned = words(car['owned']);
  // Only what has been paid for may be fitted.
  const fitted = Object.fromEntries(Object.entries(record(car['fitted'])).filter((e): e is [string, string] => e[1] === 'stock' || owned.includes(`${e[0]}:${String(e[1])}`)));
  return {
    version: SAVE_VERSION, config: parseVehicleConfig(raw['config']), bests, ghosts: { ...record(raw['ghosts']) },
    credits: count(raw['credits'], STARTING_CREDITS), reputation: count(raw['reputation'], 0), parts: words(raw['parts']),
    car: { owned, fitted, tuning: numbers(car['tuning']) },
  };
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
