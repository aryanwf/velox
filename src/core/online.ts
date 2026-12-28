/**
 * Online races: what Gameplay and UI know of a room. `src/net/` drives Gameplay through OnlineGame and offers UI
 * Online; main.ts connects them.
 */
import type { CarState } from './carState';
import type { VehicleConfig, VehicleModelId } from './vehicleConfig';

export const MAX_PLAYERS = 8;
export const MAX_LAPS = 20;
export const NAME_LENGTH = 16;
export const CODE_LENGTH = 6;
/** The letters of a room code: no I, O, 0 or 1. */
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** The address of the game on the web, for a link from a copy that runs on the player's own computer. */
export const SITE = 'https://veloxrace.pages.dev';
/** The closed circuits a room may race on. */
export const CIRCUITS: readonly string[] = ['lantern-mile', 'copperyard', 'ringway', 'boulevard'];

/** Why a player is not, or no longer, in a room. */
export const REASONS = ['full', 'no-room', 'taken', 'started', 'token', 'replaced', 'version', 'bad-message', 'rate', 'limit', 'idle', 'closed', 'lost'] as const;
export type Reason = (typeof REASONS)[number];
/** `unreachable` never got through to a room; `world` could not load the room's route. */
export type Problem = Reason | 'unreachable' | 'world';

export const UNREACHABLE =
  "The race server can't be reached. Check your connection. It may also be that today's free allowance for online races is used up; it starts again at 00:00 UTC.";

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

/** What a player typed, as a code, or null. */
export function parseRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c)) ? code : null;
}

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

/* ---------- What Gameplay does for a room ---------- */

/** One race of a room, as Gameplay drives it. */
export interface OnlineRace {
  readonly laps: number;
  /** This player's slot. */
  readonly slot: number;
  /** Everybody who takes part, this player included, by slot. */
  readonly drivers: readonly PlayerView[];
  /** Where the room last saw this car, for a page that comes into a race already under way. */
  readonly you: { readonly s: number; readonly x: number } | null;
  /** Seconds until the start signal by the room's clock, 0 or less once it is given. */
  startsIn(): number;
  /** The room's latest word on one player, or null once it has none. */
  player(slot: number): PlayerView | null;
  /** Writes another car as it is to be drawn in this frame. Returns the ms since its newest state, or null with nothing to draw. */
  car(slot: number, out: CarState): number | null;
  /** The player gives up on the race and leaves the room. */
  quit(): void;
  /** Back to the lobby, after the results. */
  rematch(): void;
}

export interface OnlineGame {
  /** A car of this model in the colours saved for it in this browser, or else in those of the factory. */
  look(model: VehicleModelId): VehicleConfig;
  /** In the lobby: has the cars of the others made ready for drawing, unseen. */
  expect(drivers: readonly PlayerView[], slot: number): void;
  /** Puts everybody on the grid. */
  race(race: OnlineRace): void;
  /** Once per rendered frame: places the cars of the others. `dt` in seconds, `alpha` as in FrameInfo. */
  frame(dt: number, alpha: number): void;
  /** Fills `out` with this car as it is on screen. False outside a race. */
  own(out: CarState, alpha: number): boolean;
  /** The car stands: for a hidden page, on which nothing is simulated. */
  halt(): void;
  results(results: readonly Result[]): void;
  /** The race is over for good: back to the title, with the player's own car. */
  end(): void;
}

/* ---------- What a menu drives ---------- */

export interface OnlineView {
  /** Null outside a room. */
  readonly code: string | null;
  readonly phase: 'off' | 'joining' | Phase;
  /** Settings, players, host, results. Null until the room has answered. */
  readonly room: RoomView | null;
  readonly slot: number | null;
  /** A lost line is being got back. */
  readonly reconnecting: boolean;
  /** To the room and back, ms. */
  readonly roundTrip: number | null;
  /** Why the last room is over, until another one is tried or leave() is called. */
  readonly problem: Problem | null;
}

export interface Online {
  readonly view: OnlineView;
  /** Told when anything but `roundTrip` changes. Returns how to stop listening. */
  subscribe(listener: () => void): () => void;
  create(name: string, car: VehicleConfig, settings: RaceSettings): void;
  /** False, and nothing done, when `code` cannot be a room code. */
  join(code: string, name: string, car: VehicleConfig): boolean;
  /** Also clears `problem`. May load the page anew, to return to where the player was. */
  leave(): void;
  ready(ready: boolean): void;
  /** In the lobby. */
  setCar(name: string, car: VehicleConfig): void;
  /** In the lobby, the host only. */
  setSettings(settings: RaceSettings): void;
  /** From the results back to the lobby. */
  rematch(): void;
  /** As OnlineGame.look: what to offer as `car`, which may be repainted without touching the garage. */
  look(model: VehicleModelId): VehicleConfig;
}
