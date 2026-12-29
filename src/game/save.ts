import type { KeptSave, SaveNotice } from '../core/ui';
import { parseVehicleConfig, renewFactoryLook, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';
import { CARS } from './car/cars';

const STORE = 'nsr-save';
/** The last save that could be read, for the day when the one in use cannot be. */
const GOOD = 'nsr-save-good';
/** Saves that this version must not simply write over, byte for byte. */
const KEPT = ['nsr-save-kept', 'nsr-save-kept-2', 'nsr-save-kept-3'];
/** A save without a version, as the first ones were, has one of these. */
const SIGNS = ['bestScore', 'config', 'bests', 'ghosts', 'credits', 'reputation', 'parts', 'model', 'car', 'cars'];
export const SAVE_VERSION = 10;
/** Since version 5 the finish of the snow stage is 230 m earlier, so older times there cannot be compared. */
const SHORTENED = ['whitepine-rally', 'whitepine-stage'];
/** Generous on purpose: a new player can buy a car or a set of kits straight away. */
const STARTING_CREDITS = 50_000;
/** Before version 8 a new player had 4,000. Saves from then get the difference; storing them as version 8 ends that. */
const TOP_UP = 46_000;

/** One car in the garage and what has been done to it. */
export interface CarSave {
  config: VehicleConfig;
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
  /** The car being driven; always one of `cars`. */
  model: VehicleModelId;
  /** Best headline per mode, in the unit of that mode. */
  bests: Record<string, number>;
  /** Keys in bests from before version 6, when tyres never got warm: times that are easier to beat now. */
  older: string[];
  /** Best laps by track, checked against the track when they are used. */
  ghosts: Record<string, unknown>;
  credits: number;
  reputation: number;
  /** Difficulty to suggest, or null as long as it follows from the results. */
  level: string | null;
  /** Bought body parts, as 'slot:part'. */
  parts: string[];
  /** The cars that have been bought, by model. */
  cars: Partial<Record<VehicleModelId, CarSave>>;
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const numbers = (value: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(record(value)).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])));

const words = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string'))] : []);
const count = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : fallback);

/** A car as it leaves the shop, or as it was saved. */
export function parseCar(model: VehicleModelId, input: unknown): CarSave {
  const raw = record(input);
  const owned = words(raw['owned']);
  // Only what has been paid for may be fitted.
  const fitted = Object.fromEntries(Object.entries(record(raw['fitted'])).filter((e): e is [string, string] => e[1] === 'stock' || owned.includes(`${e[0]}:${String(e[1])}`)));
  return { config: parseVehicleConfig({ ...record(raw['config']), model }), owned, fitted, tuning: numbers(raw['tuning']) };
}

/** Turns anything, such as an older or damaged save, into a valid one. */
export function parseSave(input: unknown): Save {
  const raw = record(input);
  const bests = numbers(raw['bests']);
  // Version 1 knew only free run.
  if (typeof raw['bestScore'] === 'number' && raw['bestScore'] > 0) bests['free'] ??= raw['bestScore'];
  if (!(typeof raw['version'] === 'number' && raw['version'] >= 5)) for (const id of SHORTENED) delete bests[id];
  const older = typeof raw['version'] === 'number' && raw['version'] >= 6 ? words(raw['older']) : Object.keys(bests);
  // Before version 4 there was only the H7.
  const garage = { h7: { ...record(raw['car']), config: raw['config'] }, ...record(raw['cars']) } as Record<string, unknown>;
  const cars: Save['cars'] = {};
  for (const { model, price } of CARS) if (price === 0 || model in garage) cars[model] = parseCar(model, garage[model]);
  // Version 7 brought new factory looks.
  if (!(typeof raw['version'] === 'number' && raw['version'] >= 7)) for (const car of Object.values(cars)) car.config = renewFactoryLook(car.config);
  const model = CARS.find((c) => c.model === raw['model'] && c.modelled && cars[c.model])?.model ?? CARS[0]!.model;
  // A save without credits counts as new, so it ends up with the starting credits either way.
  const topUp = typeof raw['version'] === 'number' && raw['version'] >= 8 ? 0 : TOP_UP;
  return {
    version: SAVE_VERSION, model, level: typeof raw['level'] === 'string' ? raw['level'] : null, bests, older, ghosts: { ...record(raw['ghosts']) },
    credits: count(raw['credits'], STARTING_CREDITS - topUp) + topUp, reputation: count(raw['reputation'], 0), parts: words(raw['parts']),
    cars,
  };
}

/** What a stored text is to this version. `save` is null when it cannot be read. */
function readStored(text: string): { readonly save: Save | null; readonly newer: boolean } {
  // Told by the number alone: what a newer version writes may be more than this one can read.
  let newer = false;
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
      const { version } = raw as { version?: unknown };
      const keys = Object.keys(raw);
      // An empty object holds nothing that could be lost.
      if (typeof version === 'number' || (version === undefined && (keys.length === 0 || keys.some((key) => SIGNS.includes(key))))) {
        newer = typeof version === 'number' && version > SAVE_VERSION;
        return { save: parseSave(raw), newer };
      }
    }
  } catch {
    // Not a save.
  }
  return { save: null, newer };
}

/** Puts a copy of a stored text aside. False when the browser does not take it: then the text must stay where it is. */
function keep(text: string): boolean {
  try {
    const held = KEPT.map((key) => localStorage.getItem(key));
    if (held.includes(text)) return true;
    const free = held.indexOf(null);
    localStorage.setItem(KEPT[free < 0 ? KEPT.length - 1 : free]!, text);
    return true;
  } catch {
    return false;
  }
}

function keepGood(text: string): void {
  try {
    if (localStorage.getItem(GOOD) !== text) localStorage.setItem(GOOD, text);
  } catch {
    // No room for a second one.
  }
}

/** Writes the save in use. Where there is no room, the second copy makes way: this one matters more. */
function write(text: string): void {
  try {
    localStorage.setItem(STORE, text);
  } catch (error) {
    const spare = localStorage.getItem(GOOD);
    if (spare === null) throw error;
    localStorage.removeItem(GOOD);
    try {
      localStorage.setItem(STORE, text);
    } catch (again) {
      localStorage.setItem(GOOD, spare);
      throw again;
    }
  }
}

let notice: SaveNotice | null = null;

/** What went wrong with the saved game on this visit, for the player to be told. */
export const saveNotice = (): SaveNotice | null => notice;

/** The texts that have been put aside, as they were. */
export function keptSaves(): string[] {
  try {
    return KEPT.flatMap((key) => localStorage.getItem(key) ?? []);
  } catch {
    return [];
  }
}

/** What a text that was put aside is to this version, which may be newer than the one that put it aside. */
export function keptKind(text: string): KeptSave['kind'] {
  const { save, newer } = readStored(text);
  return newer ? 'newer' : save ? 'loadable' : 'unreadable';
}

export function loadSave(): Save {
  notice = null;
  let text: string | null;
  try {
    text = localStorage.getItem(STORE);
  } catch {
    notice = 'unsaved';
    return parseSave({});
  }
  if (text === null) return parseSave({});
  const found = readStored(text);
  if (found.save && !found.newer) {
    keepGood(text);
    return found.save;
  }
  let earlier: Save | null = null;
  if (!found.save) {
    try {
      earlier = readStored(localStorage.getItem(GOOD) ?? '').save;
    } catch {
      // As if there were none.
    }
  }
  notice = !keep(text) ? 'untouched' : found.newer ? 'newer' : earlier ? 'earlier' : 'restarted';
  return found.save ?? earlier ?? parseSave({});
}

export function storeSave(save: Save): void {
  try {
    const present = localStorage.getItem(STORE);
    if (present !== null) {
      // Another tab, perhaps with a newer version of the game, may have written since this page loaded.
      const found = readStored(present);
      if (!found.save || found.newer) {
        if (!keep(present)) {
          notice = 'untouched';
          return;
        }
        if (notice === null || notice === 'untouched') notice = found.newer ? 'newer' : 'kept';
      }
    }
    const text = JSON.stringify(save);
    write(text);
    keepGood(text);
    if (notice === 'unsaved') notice = null;
  } catch {
    // Private windows may refuse storage; progress then lasts until the page closes.
    notice = 'unsaved';
  }
}
