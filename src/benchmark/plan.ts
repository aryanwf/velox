/** What the benchmark drives, what its address may say, and what it carries over the reload between two maps. */
import type { QualityName } from '../core/config';
import { parseTrials, type TrialName } from '../core/trials';
import type { SceneResult, Machine } from './report';

export interface Scene {
  readonly id: string;
  readonly name: string;
  /** For the result: what the scene shows. */
  readonly shows: string;
  readonly trackId: string;
  readonly eventId: string;
  readonly condition: string;
  readonly time: string | null;
}

export const SCENES: readonly Scene[] = [
  { id: 'city', name: 'City', shows: 'rain, night', trackId: 'boulevard', eventId: 'boulevard-sprint', condition: 'rain', time: 'night' },
  { id: 'snow', name: 'Snow', shows: 'snowfall', trackId: 'whitepine', eventId: 'whitepine-rally', condition: 'snowfall', time: null },
  { id: 'motorway', name: 'Motorway', shows: 'day', trackId: 'varnmoor', eventId: 'varnmoor-sprint', condition: 'day', time: null },
];

export const DIFFICULTY = 'steady';

export interface Options {
  readonly quality: QualityName;
  /** Drawing resolution. */
  readonly width: number;
  readonly height: number;
  /** Simulated seconds that are driven before measuring, and that are measured. */
  readonly warmup: number;
  readonly seconds: number;
  /** Options on trial that the address has on. */
  readonly trials: readonly TrialName[];
}

const STANDARD: Options = { quality: 'high', width: 1920, height: 1080, warmup: 6, seconds: 20, trials: [] };

/** Whether results can be compared with those of other runs. The quality may differ: it is part of every result. */
export const isStandard = ({ width, height, warmup, seconds }: Options): boolean =>
  width === STANDARD.width && height === STANDARD.height && warmup === STANDARD.warmup && seconds === STANDARD.seconds;

/** `size`, `seconds` and `warmup` are for testing the benchmark itself. */
export function readOptions(search: string): Options {
  const query = new URLSearchParams(search);
  const number = (key: string, least: number, most: number, fallback: number) => {
    const raw = query.get(key);
    const value = Number(raw);
    return raw !== null && raw !== '' && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : fallback;
  };
  const size = /^(\d+)x(\d+)$/.exec(query.get('size') ?? '');
  const within = (value: string, least: number, most: number) => Math.min(most, Math.max(least, Number(value)));
  return {
    quality: (['low', 'medium', 'high', 'ultra'] as const).find((name) => name === query.get('quality')) ?? STANDARD.quality,
    width: size ? within(size[1]!, 64, 3840) : STANDARD.width,
    height: size ? within(size[2]!, 36, 2160) : STANDARD.height,
    warmup: number('warmup', 0, 60, STANDARD.warmup),
    seconds: number('seconds', 0.1, 600, STANDARD.seconds),
    trials: [...parseTrials(search)],
  };
}

/** The part of the address that asks for a run with these options. */
function optionsQuery(options: Options): string {
  const parts = ['benchmark'];
  if (options.quality !== STANDARD.quality) parts.push(`quality=${options.quality}`);
  if (options.width !== STANDARD.width || options.height !== STANDARD.height) parts.push(`size=${options.width}x${options.height}`);
  if (options.seconds !== STANDARD.seconds) parts.push(`seconds=${options.seconds}`);
  if (options.warmup !== STANDARD.warmup) parts.push(`warmup=${options.warmup}`);
  if (options.trials.length > 0) parts.push(`trial=${options.trials.join(',')}`);
  return parts.join('&');
}

/** The address of the start of a run. */
export const startAddress = (path: string, options: Options): string => `${path}?${optionsQuery(options)}`;

/** The maps read their conditions from the address while they load. */
export function sceneAddress(path: string, options: Options, scene: Scene): string {
  const time = scene.time === null ? '' : `&time=${scene.time}`;
  return `${startAddress(path, options)}&track=${scene.trackId}&weather=${scene.condition}${time}`;
}

/** What one page of a run hands to the next. */
export interface Carry {
  readonly results: readonly SceneResult[];
  /** From the first scene. */
  readonly machine: Machine | null;
  /** The next scene is being driven again. */
  readonly restarted: boolean;
  /** The run began again from the first scene, because what had been carried was too old. */
  readonly startedOver: boolean;
}

export const fresh = (): Carry => ({ results: [], machine: null, restarted: false, startedOver: false });

const STORE = 'nsr-benchmark';
/** Milliseconds. A page that the benchmark itself asked for arrives much sooner. */
const STALE = 30 * 60_000;

/** Written just before the page is left. False when it cannot be kept, and the run cannot go on. */
export function keepCarry(storage: () => Storage, carry: Carry, options: Options, version: string, now: number): boolean {
  try {
    const text = JSON.stringify({ ...carry, version, options: optionsQuery(options), at: now });
    storage().setItem(STORE, text);
    return storage().getItem(STORE) === text;
  } catch {
    return false;
  }
}

/**
 * What the page before left, or a fresh start. It is used up by reading it, so that a reload by the player starts over,
 * and results of another version of the game or of other options are never mixed in.
 */
export function takeCarry(storage: () => Storage, options: Options, version: string, now: number): Carry {
  try {
    const raw = storage().getItem(STORE);
    storage().removeItem(STORE);
    const kept = JSON.parse(raw ?? 'null') as (Partial<Carry> & { version?: unknown; options?: unknown; at?: unknown }) | null;
    if (!kept || kept.version !== version || kept.options !== optionsQuery(options)) return fresh();
    if (typeof kept.at !== 'number') return fresh();
    if (!(now - kept.at >= 0 && now - kept.at < STALE)) return { ...fresh(), startedOver: true };
    const { results, machine } = kept;
    if (!Array.isArray(results) || results.length >= SCENES.length || !results.every((r, i) => r?.id === SCENES[i]!.id)) return fresh();
    if (results.length > 0 && typeof machine?.chip !== 'string') return fresh();
    return { results, machine: machine ?? null, restarted: kept.restarted === true, startedOver: kept.startedOver === true };
  } catch {
    return fresh();
  }
}

export function dropCarry(storage: () => Storage): void {
  try {
    storage().removeItem(STORE);
  } catch {
    // Nothing is kept here.
  }
}
