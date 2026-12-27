import type { Preferences } from './preferences';

export const WEATHERS = ['clear', 'drizzle', 'rain', 'storm'] as const;
export type Weather = (typeof WEATHERS)[number];

export const TIMES_OF_DAY = ['night', 'dawn', 'day', 'dusk'] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

/**
 * What the player may change while the game runs. Render reads it every frame, so a menu only has to assign.
 * Weather and time of day apply to stages 5 and 6; the stages below keep the look of the reel.
 */
export interface GraphicsSettings {
  /** 0 off .. 1 full. */
  motionBlur: number;
  /** Raindrops on the lens. */
  lensDrops: boolean;
  /** Lowers the resolution when frames take too long. Never active in a frozen frame. */
  dynamicResolution: boolean;
  weather: Weather;
  timeOfDay: TimeOfDay;
}

/** Names in `?weather=` that also say the time of day, as offered in maps.ts. */
const CONDITIONS: Readonly<Record<string, readonly [Weather, TimeOfDay]>> = {
  dawn: ['clear', 'dawn'],
  day: ['clear', 'day'],
  rainyDay: ['rain', 'day'],
  dusk: ['clear', 'dusk'],
};

/** Defaults are the look of the reel. URL: blur=0..1, drops=0, dynres=0, weather=, time=. */
export function parseSettings(search: string): GraphicsSettings {
  const q = new URLSearchParams(search);
  const [weather, timeOfDay] = CONDITIONS[q.get('weather') ?? ''] ?? [];
  const blur = Number(q.get('blur') || 1);
  return {
    motionBlur: Number.isFinite(blur) ? Math.min(1, Math.max(0, blur)) : 1,
    lensDrops: q.get('drops') !== '0',
    dynamicResolution: q.get('dynres') !== '0',
    weather: WEATHERS.find((name) => name === q.get('weather')) ?? weather ?? 'rain',
    timeOfDay: TIMES_OF_DAY.find((name) => name === q.get('time')) ?? timeOfDay ?? 'night',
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
