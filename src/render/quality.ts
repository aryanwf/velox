import type { QualityName, QualitySettings } from '../core/config';

/** Counts of samples, particles and steps per effect are chosen by name where the effect is. */
export const QUALITY_PRESETS: Readonly<Record<QualityName, QualitySettings>> = {
  low: { name: 'low', pixelRatioCap: 1, msaa: 0, reflectionScale: 0.25, drawDistance: 384, propDensity: 0.5, maxDynamicLights: 4, maxVolumetricLights: 8, rainDrops: 1200 },
  medium: { name: 'medium', pixelRatioCap: 1, msaa: 2, reflectionScale: 0.4, drawDistance: 512, propDensity: 0.75, maxDynamicLights: 6, maxVolumetricLights: 14, rainDrops: 3000 },
  high: { name: 'high', pixelRatioCap: 1, msaa: 4, reflectionScale: 0.5, drawDistance: 640, propDensity: 1, maxDynamicLights: 8, maxVolumetricLights: 24, rainDrops: 6000 },
  ultra: { name: 'ultra', pixelRatioCap: 1.5, msaa: 4, reflectionScale: 0.75, drawDistance: 768, propDensity: 1, maxDynamicLights: 12, maxVolumetricLights: 32, rainDrops: 10000 },
};

/** Share of the screen's resolution that the scene is drawn at. The last pass enlarges it. */
export const BASE_SCALE: Readonly<Record<QualityName, number>> = { low: 0.7, medium: 0.85, high: 1, ultra: 1 };

/** Frames per face of the street cube around the player. */
export const PROBE_EVERY: Readonly<Record<QualityName, number>> = { low: 3, medium: 2, high: 1, ultra: 1 };
