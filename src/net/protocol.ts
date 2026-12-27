/**
 * What browser and room say to each other: JSON for everything but the car states, which are binary (state.ts).
 * Neither side trusts what arrives: every message goes through a parse function here.
 */
import { MAP_OFFERS } from '../core/maps';
import { TRACKS } from '../core/tracks';
import { parseVehicleConfig, type VehicleConfig } from '../core/vehicleConfig';

export const PROTOCOL_VERSION = 1;

export const MAX_PLAYERS = 8;
export const MAX_LAPS = 20;
export const NAME_LENGTH = 16;
/** Longest message a browser may send, characters or bytes. */
export const MAX_MESSAGE = 2048;
/** Car states a second while driving. The room holds the setting and tells the players. */
export const STATE_RATE = { min: 10, max: 20, standard: 20 } as const;
/** The closed circuits a room may race on. */
export const CIRCUITS: readonly string[] = ['lantern-mile', 'copperyard', 'ringway', 'boulevard'];

/** Why a player is not, or no longer, in a room. */
export const REASONS = ['full', 'no-room', 'taken', 'started', 'token', 'replaced', 'version', 'bad-message', 'rate', 'limit', 'idle', 'closed', 'lost'] as const;
export type Reason = (typeof REASONS)[number];

export interface RaceSettings {
  readonly track: string;
  readonly laps: number;
  readonly weather: string;
  readonly time: string;
  /** Most players. */
  readonly max: number;
}

export type Phase = 'lobby' | 'countdown' | 'racing' | 'results';

export interface PlayerView {
  readonly slot: number;
  /** Plain text: never put it into a page as HTML. */
  readonly name: string;
  readonly car: VehicleConfig;
  readonly ready: boolean;
  readonly online: boolean;
  /** Place on the grid, 0 in front. */
  readonly grid: number;
  /** Race time in ms. */
  readonly finish: number | null;
  readonly out: 'left' | 'unclassified' | null;
}

export interface Result {
  readonly slot: number;
  readonly name: string;
  readonly place: number | null;
  /** Race time in ms. */
  readonly time: number | null;
  readonly status: 'finished' | 'dnf' | 'unclassified';
}

export interface RoomView {
  readonly phase: Phase;
  readonly settings: RaceSettings;
  readonly seed: number;
  readonly stateRate: number;
  readonly host: number;
  /** Room time of the start signal, ms. */
  readonly start: number | null;
  readonly players: readonly PlayerView[];
  readonly results: readonly Result[] | null;
}

export type ClientMessage =
  | { t: 'create'; v: number; name: string; car: VehicleConfig; settings: RaceSettings }
  | { t: 'join'; v: number; name: string; car: VehicleConfig }
  | { t: 'resume'; v: number; token: string }
  | { t: 'ready'; ready: boolean }
  | { t: 'car'; name: string; car: VehicleConfig }
  | { t: 'settings'; settings: RaceSettings }
  | { t: 'ping'; at: number }
  | { t: 'rematch' }
  | { t: 'leave' };

export type ServerMessage =
  /** `you` is where the room last saw your car in this race, for a browser that reloaded. */
  | { t: 'welcome'; v: number; slot: number; token: string; now: number; stateRate: number; you: { s: number; x: number; time: number } | null }
  | { t: 'room'; room: RoomView }
  | { t: 'pong'; at: number; now: number }
  | { t: 'error'; code: Reason };

/** A name as others may see it: no control, direction or invisible characters. */
export function cleanName(input: unknown): string {
  if (typeof input !== 'string') return '';
  const shown = input
    .slice(0, 200)
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .replace(/[\p{C}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/ +/g, ' ')
    .trim();
  return [...shown].slice(0, NAME_LENGTH).join('').trim();
}

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

/** A new room code. `random` returns an unsigned 32-bit number. */
export const roomCode = (random: () => number): string =>
  Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[random() >>> 27]).join('');

/** What a player typed, as a code, or null. */
export function parseRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c)) ? code : null;
}

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : null);
const int = (value: unknown, least: number, most: number): value is number => Number.isInteger(value) && (value as number) >= least && (value as number) <= most;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const token = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
const nameOf = (value: unknown) => cleanName(value) || 'Driver';

function json(text: string): Fields | null {
  try {
    return fields(JSON.parse(text));
  } catch {
    return null;
  }
}

export function parseSettings(input: unknown): RaceSettings | null {
  const raw = fields(input);
  if (!raw) return null;
  const { track, laps, weather, time, max } = raw;
  if (typeof track !== 'string' || !CIRCUITS.includes(track) || !TRACKS[track]?.closed) return null;
  const offer = MAP_OFFERS.find((o) => o.id === TRACKS[track]!.map)!;
  if (!offer.conditions.some((c) => c.id === weather) || !offer.times?.some((c) => c.id === time)) return null;
  if (!int(laps, 1, MAX_LAPS) || !int(max, 2, MAX_PLAYERS)) return null;
  return { track, laps, weather: weather as string, time: time as string, max };
}

/** 'version' for a greeting in another version of the protocol, null for anything else that is wrong. */
export function parseClientMessage(text: string): ClientMessage | 'version' | null {
  const m = json(text);
  if (!m) return null;
  switch (m['t']) {
    case 'create':
    case 'join':
    case 'resume': {
      if (m['v'] !== PROTOCOL_VERSION) return 'version';
      if (m['t'] === 'resume') return token(m['token']) ? { t: 'resume', v: PROTOCOL_VERSION, token: m['token'] } : null;
      if (!fields(m['car'])) return null;
      const who = { v: PROTOCOL_VERSION, name: nameOf(m['name']), car: parseVehicleConfig(m['car']) };
      if (m['t'] === 'join') return { t: 'join', ...who };
      const settings = parseSettings(m['settings']);
      return settings && { t: 'create', ...who, settings };
    }
    case 'ready':
      return typeof m['ready'] === 'boolean' ? { t: 'ready', ready: m['ready'] } : null;
    case 'car':
      return fields(m['car']) ? { t: 'car', name: nameOf(m['name']), car: parseVehicleConfig(m['car']) } : null;
    case 'settings': {
      const settings = parseSettings(m['settings']);
      return settings && { t: 'settings', settings };
    }
    case 'ping':
      return finite(m['at']) ? { t: 'ping', at: m['at'] } : null;
    case 'rematch':
    case 'leave':
      return { t: m['t'] };
    default:
      return null;
  }
}

function parsePlayer(input: unknown): PlayerView | null {
  const p = fields(input);
  if (!p) return null;
  const { slot, ready, online, grid, finish, out } = p;
  if (!int(slot, 0, MAX_PLAYERS - 1) || !int(grid, 0, MAX_PLAYERS - 1) || typeof ready !== 'boolean' || typeof online !== 'boolean') return null;
  if (!(finish === null || finite(finish)) || !(out === null || out === 'left' || out === 'unclassified')) return null;
  return { slot, name: nameOf(p['name']), car: parseVehicleConfig(p['car']), ready, online, grid, finish, out };
}

function parseResult(input: unknown): Result | null {
  const r = fields(input);
  if (!r) return null;
  const { slot, place, time, status } = r;
  if (!int(slot, 0, MAX_PLAYERS - 1) || !(place === null || int(place, 1, MAX_PLAYERS)) || !(time === null || finite(time))) return null;
  if (status !== 'finished' && status !== 'dnf' && status !== 'unclassified') return null;
  return { slot, name: nameOf(r['name']), place, time, status };
}

function list<T>(input: unknown, parse: (value: unknown) => T | null): T[] | null {
  if (!Array.isArray(input) || input.length > MAX_PLAYERS) return null;
  const out = input.map(parse);
  return out.includes(null) ? null : (out as T[]);
}

function parseRoom(input: unknown): RoomView | null {
  const r = fields(input);
  if (!r) return null;
  const { phase, seed, stateRate, host, start } = r;
  if (phase !== 'lobby' && phase !== 'countdown' && phase !== 'racing' && phase !== 'results') return null;
  if (!finite(seed) || !int(stateRate, STATE_RATE.min, STATE_RATE.max) || !int(host, 0, MAX_PLAYERS - 1) || !(start === null || finite(start))) return null;
  const settings = parseSettings(r['settings']);
  const players = list(r['players'], parsePlayer);
  const results = r['results'] === null ? null : list(r['results'], parseResult);
  if (!settings || !players || (r['results'] !== null && !results)) return null;
  return { phase, settings, seed, stateRate, host, start, players, results };
}

export function parseServerMessage(text: string): ServerMessage | 'version' | null {
  const m = json(text);
  if (!m) return null;
  switch (m['t']) {
    case 'welcome': {
      if (m['v'] !== PROTOCOL_VERSION) return 'version';
      const { slot, now, stateRate } = m;
      const you = fields(m['you']);
      if (!int(slot, 0, MAX_PLAYERS - 1) || !token(m['token']) || !finite(now) || !int(stateRate, STATE_RATE.min, STATE_RATE.max)) return null;
      if (m['you'] !== null && !(you && finite(you['s']) && finite(you['x']) && finite(you['time']))) return null;
      return { t: 'welcome', v: PROTOCOL_VERSION, slot, token: m['token'], now, stateRate, you: you && { s: you['s'] as number, x: you['x'] as number, time: you['time'] as number } };
    }
    case 'room': {
      const room = parseRoom(m['room']);
      return room && { t: 'room', room };
    }
    case 'pong':
      return finite(m['at']) && finite(m['now']) ? { t: 'pong', at: m['at'], now: m['now'] } : null;
    case 'error':
      return REASONS.includes(m['code'] as Reason) ? { t: 'error', code: m['code'] as Reason } : null;
    default:
      return null;
  }
}
