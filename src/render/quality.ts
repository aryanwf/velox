import type { QualityName, QualitySettings } from '../core/config';

/** Counts of samples, particles and steps per effect are chosen by name where the effect is. */
export const QUALITY_PRESETS: Readonly<Record<QualityName, QualitySettings>> = {
  low: { name: 'low', msaa: 0, reflectionScale: 0.25, drawDistance: 384, propDensity: 0.5, maxDynamicLights: 4, maxVolumetricLights: 8, rainDrops: 1200 },
  medium: { name: 'medium', msaa: 2, reflectionScale: 0.4, drawDistance: 512, propDensity: 0.75, maxDynamicLights: 6, maxVolumetricLights: 14, rainDrops: 3000 },
  high: { name: 'high', msaa: 4, reflectionScale: 0.5, drawDistance: 640, propDensity: 1, maxDynamicLights: 8, maxVolumetricLights: 24, rainDrops: 6000 },
  ultra: { name: 'ultra', msaa: 4, reflectionScale: 0.8, drawDistance: 768, propDensity: 1, maxDynamicLights: 12, maxVolumetricLights: 32, rainDrops: 10000 },
};

/** Share of the screen's resolution that the scene is drawn at. The last pass fits it to the canvas. */
export const BASE_SCALE: Readonly<Record<QualityName, number>> = { low: 0.7, medium: 0.85, high: 1, ultra: 1.2 };

/**
 * Pixels that a preset is made for. Windows often scales a laptop's display, so the size of the page in CSS pixels says
 * little; a display with more pixels than this gets an enlarged picture, but never less than one pixel per CSS pixel.
 */
export const FULL_PIXELS: Readonly<Record<QualityName, number>> = { low: 1920 * 1080, medium: 1920 * 1080, high: 1920 * 1080, ultra: 2560 * 1440 };

/** Frames per face of the street cube around the player. */
export const PROBE_EVERY: Readonly<Record<QualityName, number>> = { low: 3, medium: 2, high: 1, ultra: 1 };

/**
 * The most that the scene is drawn at, per side, on a weaker computer on Automatic and with the trial `scale75`. It is a
 * limit on the preset's scale, not a factor of it.
 */
export const SHARP_SCALE = 0.75;
/** The automatic resolution never draws less than this share of the canvas per side. */
export const LEAST_SCALE = 0.5;
