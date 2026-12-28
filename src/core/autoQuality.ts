import type { QualityName } from './config';

/** The graphics level that the game picks by itself for a new player. Never `ultra`. */

export type AutoLevel = Exclude<QualityName, 'ultra'>;
const LEVELS: readonly AutoLevel[] = ['low', 'medium', 'high'];

/** What the browser tells about a device. */
export interface Device {
  /** The kind and name of the graphics chip, as ui/chipKind.ts reads them out of the renderer of WebGL. */
  readonly chip: 'software' | 'built-in' | 'separate' | 'apple' | 'unknown';
  readonly name: string;
  /** Gigabytes, rounded down by the browser. Not every browser says. */
  readonly memory?: number | undefined;
  readonly cores?: number | undefined;
  /** The screen in CSS pixels. */
  readonly width: number;
  readonly height: number;
  readonly touch: boolean;
}

// Estimates from where the cards stand in their makers' line-ups. None of this is measured. In particular it is assumed
// that the 4 GB laptop cards (GTX 16xx, RTX 2050 and 3050) take 2.5 to 3 times as long per frame as the RTX 4070 laptop the
// game was timed on, so that the automatic resolution still holds 60 fps at `high`. Where that is wrong, slowDrive.ts
// finds out from the driving. Not listed, and so `medium`: MX, GTX 1050 and older, RX 400 and 500, Vega, small Arc cards.
const HIGH_CARD = /\brtx\b|gtx ?(10[6-8]0|16\d\d)|\brx ?(5[5-9]|6[4-9]|[79]\d)\d\d|arc(\(tm\))? (a7|b5)\d\d/i;
/** Strong enough for `high` on a very large screen too. */
const TOP_CARD = /rtx ?[2-5]0[7-9]0|\brx ?(6[89]\d\d|7[89]\d\d|9070)|apple m\d+ (max|ultra)/i;
const STRONG_BUILT_IN = /radeon(\(tm\))? ([6-8][89]0m|80[56]0s)|\barc\b/i;
const STRONG_APPLE = /apple m\d+ (pro|max|ultra)/i;
/** Cards that start on `high` with little to spare. */
const MID_CARD = /gtx ?(10[67]0|16\d\d)|rtx ?(2050|3050|a(500|1000|2000)\b|(500|1000) ada\b)|\brx ?((55|6[45])\d\d|56\d\dm\b)/i;
/** In CSS pixels. Above this the game draws more than 1080p. */
const VERY_LARGE = 2560 * 1440;

/** A browser that hides the chip says ", or similar": the name then stands for a whole family and not for this one. */
function byChip({ chip, name }: Device): AutoLevel {
  if (chip === 'software') return 'low';
  const similar = name.endsWith(', or similar');
  if (chip === 'built-in') return !similar && STRONG_BUILT_IN.test(name) ? 'medium' : 'low';
  if (similar) return 'medium';
  if (chip === 'separate') return HIGH_CARD.test(name) ? 'high' : 'medium';
  return chip === 'apple' && STRONG_APPLE.test(name) ? 'high' : 'medium';
}

/** Whether the browser says which chip it is. Without that there is nothing to hold a very large screen against. */
const identified = ({ chip, name }: Device): boolean => chip !== 'unknown' && name !== 'Apple GPU' && !name.endsWith(', or similar');

const below = (level: AutoLevel): AutoLevel => LEVELS[Math.max(0, LEVELS.indexOf(level) - 1)]!;
const atMost = (level: AutoLevel, most: AutoLevel): AutoLevel => (LEVELS.indexOf(level) > LEVELS.indexOf(most) ? most : level);

/** The lesser of memory and cores, where the browser says. */
const leastOf = ({ memory, cores }: Device): number => Math.min(memory ?? Infinity, cores || Infinity);

export function autoLevel(device: Device): AutoLevel {
  const { width, height, name, touch } = device;
  if (touch) return 'low';
  let level = byChip(device);
  if (width * height >= VERY_LARGE && identified(device) && !TOP_CARD.test(name)) level = below(level);
  const least = leastOf(device);
  return least <= 2 ? 'low' : least <= 4 ? atMost(level, 'medium') : level;
}

/**
 * Whether a device is low or mid-range, so that on Automatic the scene is drawn at 75 % per side at most, enlarged and
 * sharpened, from the first start. `slowed` says that slow driving has lowered its level. The size of the screen does not
 * count: a strong card on a very large screen gets a lower level, but not this.
 */
export function sharpFor(device: Device, slowed = false): boolean {
  return slowed || device.touch || byChip(device) !== 'high' || MID_CARD.test(device.name) || leastOf(device) <= 4;
}

/** Kept apart from the preferences, so that a save file never carries one device's level to another. */
const STORE = 'nsr-auto-quality';

interface Kept {
  readonly level: AutoLevel;
  /** Lowered after slow driving, and the player not told yet. */
  readonly news?: boolean;
  /** The level has been lowered after slow driving. */
  readonly slowed?: boolean;
}

/** Linux drivers add their versions and the system's to the name: left out, so that an update keeps the level. */
const chipKey = (name: string): string => name.replace(/\s*\([^()]*\b(radeonsi|LLVM|DRM)\b[^()]*\)/g, '');

/** One entry per chip: a computer with two switches between them, and each has its own level. */
function readAll(): Record<string, Kept> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    return typeof all === 'object' && all !== null ? (all as Record<string, Kept>) : {};
  } catch {
    return {};
  }
}

function read(chip: string): Kept | null {
  const kept = readAll()[chip];
  return kept && LEVELS.includes(kept.level) ? kept : null;
}

function write(chip: string, kept: Kept): void {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...readAll(), [chip]: kept }));
  } catch {
    // Without storage the level is picked again on every visit.
  }
}

export interface AutoQuality {
  /** The level for this chip: picked at the first call, kept from then on, and only ever lowered. */
  level(): AutoLevel;
  /** Driving at `running` was too slow: one level lower from the next start on. */
  lower(running: QualityName): void;
  /** Whether this device is to draw at 75 % and sharpen: see sharpFor(). */
  sharp(): boolean;
  /** True once, when the game now runs at a level that was lowered to and the player has not been told. */
  takeNews(running: QualityName): boolean;
}

export function createAutoQuality(device: () => Device): AutoQuality {
  let here: Device | null = null;
  const facts = () => (here ??= device());
  const chip = () => chipKey(facts().name);
  const level = (): AutoLevel => {
    const kept = read(chip());
    if (kept) return kept.level;
    const picked = autoLevel(facts());
    write(chip(), { level: picked });
    return picked;
  };
  return {
    level,
    lower(running) {
      if (running === 'ultra' || running === 'low') return;
      const next = atMost(level(), below(running));
      if (next !== level()) write(chip(), { level: next, news: true, slowed: true });
    },
    sharp() {
      const kept = read(chip());
      return sharpFor(facts(), Boolean(kept?.slowed || kept?.news));
    },
    takeNews(running) {
      const kept = read(chip());
      if (!kept?.news || kept.level !== running) return false;
      write(chip(), { level: kept.level, slowed: true });
      return true;
    },
  };
}

/** What a visit leaves behind in a browser. With none of these the player is new. */
const TRACES = ['nsr-preferences', 'nsr-save', 'nsr-starts', 'nsr-backup', 'nsr-muted', 'nsr-chip-notice'];

export function isNewPlayer(): boolean {
  try {
    return TRACES.every((key) => localStorage.getItem(key) === null);
  } catch {
    // Nothing can be kept here, so nothing was.
    return true;
  }
}
