import type { GradeName } from '../core/environment';

/** Numbers of the colour grade in postShaders.ts. */
export interface Grade {
  /** Multiplies dark and bright tones. */
  readonly shadows: readonly [number, number, number];
  readonly highlights: readonly [number, number, number];
  /** Brightness at which shadows end and highlights begin. */
  readonly split: readonly [number, number];
  /** Saturation of dark and bright tones. */
  readonly saturation: readonly [number, number];
  /** Pulled down to black, strength of the contrast curve, strength of the vignette, film grain. */
  readonly tone: readonly [black: number, contrast: number, vignette: number, grain: number];
}

export const GRADES: Readonly<Record<GradeName, Grade>> = {
  neon: { shadows: [0.72, 0.98, 1.16], highlights: [1.06, 0.98, 0.86], split: [0.1, 0.72], saturation: [0.72, 1.05], tone: [0.022, 0.55, 0.95, 1] },
  clearNight: { shadows: [0.74, 0.94, 1.24], highlights: [1.04, 0.99, 0.9], split: [0.1, 0.7], saturation: [0.78, 1.05], tone: [0.018, 0.5, 0.85, 0.9] },
  dusk: { shadows: [0.84, 0.94, 1.2], highlights: [1.07, 0.98, 0.88], split: [0.15, 0.75], saturation: [0.85, 1.05], tone: [0.012, 0.35, 0.6, 0.6] },
  day: { shadows: [0.95, 1, 1.05], highlights: [1.01, 1, 0.97], split: [0.15, 0.8], saturation: [0.95, 1.04], tone: [0.006, 0.2, 0.3, 0.35] },
  // Blue shadows against warm snow, which keeps its texture: highlights are pulled below white.
  goldenHour: { shadows: [0.78, 0.92, 1.26], highlights: [1.06, 0.965, 0.84], split: [0.22, 0.82], saturation: [0.92, 1.08], tone: [0.012, 0.4, 0.5, 0.5] },
};
