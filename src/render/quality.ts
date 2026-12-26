import type { QualityName, QualitySettings } from '../core/config';

export const QUALITY_PRESETS: Readonly<Record<QualityName, QualitySettings>> = {
  low: { name: 'low', pixelRatioCap: 1, msaa: 0, reflectionScale: 0.25, drawDistance: 384, propDensity: 0.5, maxDynamicLights: 4, maxVolumetricLights: 8, rainDrops: 1500 },
  medium: { name: 'medium', pixelRatioCap: 1, msaa: 2, reflectionScale: 0.5, drawDistance: 512, propDensity: 0.75, maxDynamicLights: 6, maxVolumetricLights: 12, rainDrops: 3000 },
  high: { name: 'high', pixelRatioCap: 1, msaa: 4, reflectionScale: 0.5, drawDistance: 640, propDensity: 1, maxDynamicLights: 8, maxVolumetricLights: 24, rainDrops: 6000 },
  ultra: { name: 'ultra', pixelRatioCap: 1.5, msaa: 4, reflectionScale: 1, drawDistance: 768, propDensity: 1, maxDynamicLights: 12, maxVolumetricLights: 32, rainDrops: 10000 },
};
