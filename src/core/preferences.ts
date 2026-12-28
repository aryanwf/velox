import type { QualityName } from './config';
import { MUSIC_CHOICES, type MusicChoice } from './music';
import { cleanName } from './online';

/** The player's choices, kept in this browser. Saves of races and cars belong to Gameplay and live elsewhere. */

export const PREFERENCES_VERSION = 2;
const STORE = 'nsr-preferences';

/** Held or pressed while driving. Steering on a gamepad is always the left stick or the d-pad. */
export const KEY_ACTIONS = [
  'throttle', 'brake', 'left', 'right', 'handbrake', 'shiftUp', 'shiftDown', 'clutch', 'camera', 'lookBack', 'rewind', 'recover', 'pause', 'boost', 'frameRate', 'nextTrack',
] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];
export const PAD_ACTIONS = [
  'throttle', 'brake', 'handbrake', 'shiftUp', 'shiftDown', 'clutch', 'camera', 'lookBack', 'rewind', 'recover', 'pause', 'boost',
] as const;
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
  handbrake: ['Space'],
  shiftUp: ['KeyE'],
  shiftDown: ['KeyQ'],
  clutch: ['KeyF'],
  camera: ['KeyC'],
  lookBack: ['KeyV'],
  rewind: ['Backspace'],
  recover: ['KeyR'],
  pause: ['Escape', 'KeyP'],
  boost: ['ShiftLeft', 'ShiftRight'],
  frameRate: ['KeyI'],
  nextTrack: ['KeyN'],
});

export const defaultPad = (): PadBindings => ({
  throttle: 7, brake: 6, handbrake: 0, shiftUp: 5, shiftDown: 4, clutch: 10, camera: 11, lookBack: 1, rewind: 3, recover: 2, pause: 9, boost: 12,
});

export const CAMERA_VIEWS = ['chase', 'far', 'cockpit', 'hood', 'bumper'] as const;
export type CameraView = (typeof CAMERA_VIEWS)[number];

/** Driving aids, each the player's own choice. The first value of every list is the easiest. */
export const ASSISTS = {
  abs: ['on', 'off'],
  traction: ['on', 'off'],
  stability: ['on', 'off'],
  braking: ['full', 'light', 'off'],
  steering: ['assisted', 'normal', 'simulation'],
  line: ['full', 'braking', 'off'],
  gearbox: ['automatic', 'manual', 'clutch'],
  damage: ['none', 'looks', 'full'],
  rewind: ['on', 'off'],
} as const;
export type Assist = keyof typeof ASSISTS;
export type Assists = { [A in Assist]: (typeof ASSISTS)[A][number] };

export const VOLUMES = ['master', 'engine', 'effects', 'ambience', 'music'] as const;
export type Volume = (typeof VOLUMES)[number];

/** How much the corner of the screen says about the frame rate, in the order its key steps through. */
export const FRAME_RATES = ['off', 'short', 'long'] as const;
export type FrameRateShown = (typeof FRAME_RATES)[number];

export interface Preferences {
  version: typeof PREFERENCES_VERSION;
  /** Takes effect when the page loads. */
  quality: QualityName;
  /** The player has picked a quality in the settings, so no visit may pick another one for them. */
  qualityChosen: boolean;
  /** The game picks the quality for this device: see autoQuality.ts. `quality` is then only what it picked here. */
  qualityAuto: boolean;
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
  music: MusicChoice;
  assists: Assists;
  cameraView: CameraView;
  frameRate: FrameRateShown;
  /** Saved since the frame rate is shown by default. Without it an `off` in a save was never anybody's choice. */
  frameRateByDefault: true;
  /** 0..1; 0.5 is standard. */
  steeringSensitivity: number;
  /** 0 straight .. 1 gentle around the centre. */
  steeringCurve: number;
  /** 0..1 */
  vibration: number;
  /** 0..0.4 of the travel. */
  stickDeadzone: number;
  throttleDeadzone: number;
  brakeDeadzone: number;
  keys: KeyBindings;
  pad: PadBindings;
  /** The driving hint has been shown. */
  hintSeen: boolean;
  /** So has the one for changing gear by hand. */
  gearHintSeen: boolean;
  /** What others see in an online race. Empty until the player has been in one. */
  name: string;
}

export function defaultPreferences(): Preferences {
  return {
    version: PREFERENCES_VERSION,
    quality: 'high',
    qualityChosen: false,
    qualityAuto: false,
    units: 'kmh',
    cameraShake: 1,
    fovEffect: 1,
    motionBlur: 1,
    lensDrops: true,
    dynamicResolution: true,
    reducedMotion: 'system',
    volume: { master: 0.8, engine: 0.8, effects: 0.8, ambience: 0.8, music: 0.6 },
    music: 'drive',
    assists: {
      abs: 'on', traction: 'on', stability: 'on', braking: 'off', steering: 'assisted', line: 'braking', gearbox: 'automatic', damage: 'looks', rewind: 'on',
    },
    cameraView: 'chase',
    frameRate: 'short',
    frameRateByDefault: true,
    steeringSensitivity: 0.5,
    steeringCurve: 0.5,
    vibration: 1,
    stickDeadzone: 0.12,
    throttleDeadzone: 0.04,
    brakeDeadzone: 0.04,
    keys: defaultKeys(),
    pad: defaultPad(),
    hintSeen: false,
    gearHintSeen: false,
    name: '',
  };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const between = (value: unknown, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : fallback;

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

/**
 * Turns anything, such as an old or damaged save, into valid preferences. `unsaid` stands for the frame rate display where
 * the input says nothing about it.
 */
export function parsePreferences(input: unknown, unsaid: FrameRateShown = 'short'): Preferences {
  const raw = record(input);
  const out = defaultPreferences();
  out.quality = oneOf(raw['quality'], ['low', 'medium', 'high', 'ultra'], out.quality);
  // Saves from before it was noted: anything but the standard was picked by the player.
  out.qualityChosen = flag(raw['qualityChosen'], out.quality !== 'high');
  out.qualityAuto = flag(raw['qualityAuto'], false);
  if (out.qualityAuto) Object.assign(out, { quality: 'high', qualityChosen: false });
  out.name = cleanName(raw['name']);
  out.units = oneOf(raw['units'], ['kmh', 'mph'], out.units);
  out.reducedMotion = oneOf(raw['reducedMotion'], ['system', 'on', 'off'], out.reducedMotion);
  for (const key of ['cameraShake', 'fovEffect', 'motionBlur'] as const) out[key] = between(raw[key], 1, out[key]);
  for (const key of ['lensDrops', 'dynamicResolution', 'hintSeen', 'gearHintSeen'] as const) out[key] = flag(raw[key], out[key]);
  for (const key of ['stickDeadzone', 'throttleDeadzone', 'brakeDeadzone'] as const) out[key] = between(raw[key], 0.4, out[key]);
  for (const key of ['steeringSensitivity', 'steeringCurve', 'vibration'] as const) out[key] = between(raw[key], 1, out[key]);
  out.cameraView = oneOf(raw['cameraView'], CAMERA_VIEWS, out.cameraView);
  out.frameRate = oneOf(raw['frameRate'], FRAME_RATES, unsaid);
  // Until then every save said `off`, so such an `off` says nothing: it is turned on once.
  if (raw['frameRateByDefault'] !== true && out.frameRate === 'off') out.frameRate = unsaid;
  out.music = oneOf(raw['music'], MUSIC_CHOICES, out.music);
  const assists = record(raw['assists']);
  for (const name of Object.keys(ASSISTS) as Assist[]) {
    (out.assists as Record<Assist, string>)[name] = oneOf(assists[name], ASSISTS[name] as readonly string[], out.assists[name]);
  }
  const volume = record(raw['volume']);
  for (const key of VOLUMES) out.volume[key] = between(volume[key], 1, out.volume[key]);
  // Version 1 had the hovercar's keys, which would now collide with the gears.
  if (raw['version'] !== PREFERENCES_VERSION) return out;
  const keys = record(raw['keys']);
  const chosen = new Set<KeyAction>();
  for (const action of KEY_ACTIONS) {
    const codes = keys[action];
    if (!Array.isArray(codes) || codes.length === 0 || !codes.every((c) => typeof c === 'string')) continue;
    out.keys[action] = codes.slice(0, 2);
    chosen.add(action);
  }
  // A standard key goes to an action without one only if the player has not given that key to something else.
  const taken = new Set([...chosen].flatMap((action) => out.keys[action]));
  for (const action of KEY_ACTIONS) if (!chosen.has(action)) out.keys[action] = out.keys[action].filter((code) => !taken.has(code));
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

/** The saved choices that this visit has put aside, and whose they are. */
let aside: { of: Preferences; quality: QualityName; dynamicResolution: boolean } | null = null;

/** The lightest picture for this visit only, unless the player has picked a quality. What is saved stays as it was. */
export function lightenForVisit(preferences: Preferences): void {
  if (preferences.qualityChosen) return;
  aside = { of: preferences, quality: preferences.quality, dynamicResolution: preferences.dynamicResolution };
  preferences.quality = 'low';
  preferences.dynamicResolution = true;
}

/** Whether the quality in use is the visit's, not the player's own. */
export const isLightened = (preferences: Preferences): boolean => aside?.of === preferences && !preferences.qualityChosen;

/** The choices as they are to be kept, in this browser or in a save file: without what this visit has changed. */
export function toSave(preferences: Preferences): Preferences {
  const kept = aside?.of !== preferences ? preferences : {
    ...preferences,
    quality: preferences.qualityChosen ? preferences.quality : aside.quality,
    // Turned off during the visit is the player's own word.
    dynamicResolution: preferences.dynamicResolution && aside.dynamicResolution,
  };
  // A level that was picked is this device's own, and save files carry preferences to other devices.
  return kept.qualityAuto ? { ...kept, quality: 'high' } : kept;
}

export function savePreferences(preferences: Preferences): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(toSave(preferences)));
  } catch {
    // Private windows may refuse storage; the choices then last until the page closes.
  }
}
