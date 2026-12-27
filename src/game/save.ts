import { parseVehicleConfig, renewFactoryLook, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';
import { CARS } from './car/cars';

const STORE = 'nsr-save';
export const SAVE_VERSION = 8;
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
