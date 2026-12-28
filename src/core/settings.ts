import type { Preferences } from './preferences';

export const WEATHERS = ['clear', 'drizzle', 'rain', 'storm'] as const;
export type Weather = (typeof WEATHERS)[number];

export const TIMES_OF_DAY = ['night', 'dawn', 'day', 'dusk'] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

/** Colours to choose from in photo mode, on top of the grade of the place. */
export type PhotoLook = 'natural' | 'warm' | 'cold' | 'mono';

/**
 * What the player may change while the game runs. Render reads it every frame, so a menu only has to assign.
 * Weather and time of day apply to stages 5 and 6; the stages below have a fixed look.
 */
export interface GraphicsSettings {
  /** 0 off .. 1 full. */
  motionBlur: number;
  /** Raindrops on the lens. */
  lensDrops: boolean;
  /**
   * The automatic resolution: lowered when frames take too long (never in a frozen frame), and on a weaker computer on
   * Automatic quality 75 % per side at most. Off is the full resolution of the quality level.
   */
  dynamicResolution: boolean;
  weather: Weather;
  timeOfDay: TimeOfDay;
  /** Anything but 'natural' only while a picture is taken. */
  look: PhotoLook;
}

/** Defaults are a rainy night with every effect on. URL: blur=0..1, drops=0, dynres=0, weather=, time=. */
export function parseSettings(search: string): GraphicsSettings {
  const q = new URLSearchParams(search);
  const blur = Number(q.get('blur') || 1);
  return {
    motionBlur: Number.isFinite(blur) ? Math.min(1, Math.max(0, blur)) : 1,
    lensDrops: q.get('drops') !== '0',
    dynamicResolution: q.get('dynres') !== '0',
    weather: WEATHERS.find((name) => name === q.get('weather')) ?? 'rain',
    timeOfDay: TIMES_OF_DAY.find((name) => name === q.get('time')) ?? 'night',
    look: 'natural',
  };
}

/** Copies the player's saved choices into the live settings. Values given in the address win. Call it again after a change. */
export function usePreferences(settings: GraphicsSettings, preferences: Preferences, search: string): GraphicsSettings {
  const q = new URLSearchParams(search);
  if (!q.has('blur')) settings.motionBlur = preferences.motionBlur;
  if (!q.has('drops')) settings.lensDrops = preferences.lensDrops;
  if (!q.has('dynres')) settings.dynamicResolution = preferences.dynamicResolution;
  return settings;
}
