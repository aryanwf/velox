import type { QualityName } from './config';

/** The player's choices, kept in this browser. Saves of races and cars belong to Gameplay and live elsewhere. */

export const PREFERENCES_VERSION = 1;
const STORE = 'nsr-preferences';

/** Held or pressed while driving. Steering on a gamepad is always the left stick or the d-pad. */
export const KEY_ACTIONS = ['throttle', 'brake', 'left', 'right', 'boost', 'handbrake', 'recover', 'pause'] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];
export const PAD_ACTIONS = ['throttle', 'brake', 'boost', 'handbrake', 'recover', 'pause'] as const;
export type PadAction = (typeof PAD_ACTIONS)[number];

/** KeyboardEvent.code values: a main key and a spare one. */
export type KeyBindings = Record<KeyAction, string[]>;
/** Button numbers of the standard gamepad layout. */
export type PadBindings = Record<PadAction, number>;

export const defaultKeys = (): KeyBindings => ({
  throttle: ['ArrowUp', 'KeyW'],
  brake: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  boost: ['ShiftLeft', 'ShiftRight'],
  handbrake: ['Space'],
  recover: ['KeyR'],
  pause: ['Escape', 'KeyP'],
});

export const defaultPad = (): PadBindings => ({ throttle: 7, brake: 6, boost: 0, handbrake: 1, recover: 3, pause: 9 });

export const VOLUMES = ['master', 'engine', 'effects', 'ambience', 'music'] as const;
export type Volume = (typeof VOLUMES)[number];

export interface Preferences {
  version: typeof PREFERENCES_VERSION;
  /** Takes effect when the page loads. */
  quality: QualityName;
  units: 'kmh' | 'mph';
  /** 0..1 */
  cameraShake: number;
  /** 0..1, how much the view widens with speed. */
  fovEffect: number;
  /** 0..1 */
  motionBlur: number;
  lensDrops: boolean;
  dynamicResolution: boolean;
  /** `system` follows prefers-reduced-motion. */
  reducedMotion: 'system' | 'on' | 'off';
  /** 0..1 each */
  volume: Record<Volume, number>;
  /** 0..0.4 of the stick's travel. */
  stickDeadzone: number;
  keys: KeyBindings;
  pad: PadBindings;
  /** The driving hint has been shown. */
  hintSeen: boolean;
}

export function defaultPreferences(): Preferences {
  return {
    version: PREFERENCES_VERSION,
    quality: 'high',
    units: 'kmh',
    cameraShake: 1,
    fovEffect: 1,
    motionBlur: 1,
    lensDrops: true,
    dynamicResolution: true,
    reducedMotion: 'system',
    volume: { master: 0.8, engine: 0.8, effects: 0.8, ambience: 0.8, music: 0.6 },
    stickDeadzone: 0.12,
    keys: defaultKeys(),
    pad: defaultPad(),
    hintSeen: false,
  };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const between = (value: unknown, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : fallback;

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

/** Turns anything, such as an old or damaged save, into valid preferences. */
export function parsePreferences(input: unknown): Preferences {
  const raw = record(input);
  const out = defaultPreferences();
  out.quality = oneOf(raw['quality'], ['low', 'medium', 'high', 'ultra'], out.quality);
  out.units = oneOf(raw['units'], ['kmh', 'mph'], out.units);
  out.reducedMotion = oneOf(raw['reducedMotion'], ['system', 'on', 'off'], out.reducedMotion);
  for (const key of ['cameraShake', 'fovEffect', 'motionBlur'] as const) out[key] = between(raw[key], 1, out[key]);
  for (const key of ['lensDrops', 'dynamicResolution', 'hintSeen'] as const) out[key] = flag(raw[key], out[key]);
  out.stickDeadzone = between(raw['stickDeadzone'], 0.4, out.stickDeadzone);
  const volume = record(raw['volume']);
  for (const key of VOLUMES) out.volume[key] = between(volume[key], 1, out.volume[key]);
  const keys = record(raw['keys']);
  for (const action of KEY_ACTIONS) {
    const codes = keys[action];
    if (Array.isArray(codes) && codes.length > 0 && codes.every((c) => typeof c === 'string')) out.keys[action] = codes.slice(0, 2);
  }
  const pad = record(raw['pad']);
  for (const action of PAD_ACTIONS) {
    const button = pad[action];
    if (typeof button === 'number' && Number.isInteger(button) && button >= 0 && button < 32) out.pad[action] = button;
  }
  return out;
}

export function loadPreferences(): Preferences {
  try {
    return parsePreferences(JSON.parse(localStorage.getItem(STORE) ?? '{}'));
  } catch {
    return defaultPreferences();
  }
}

export function savePreferences(preferences: Preferences): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(preferences));
  } catch {
    // Private windows may refuse storage; the choices then last until the page closes.
  }
}
