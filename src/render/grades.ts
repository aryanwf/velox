import type { GradeName } from '../core/environment';
import type { PhotoLook } from '../core/settings';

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
  // Shade is dark blue and keeps kerbs and cars; bright tones stay pearl, so that warm windows are the only warm light.
  neon: { shadows: [0.78, 0.94, 1.32], highlights: [1.01, 1, 0.975], split: [0.1, 0.68], saturation: [0.86, 1.08], tone: [0.016, 0.48, 0.75, 0.8] },
  clearNight: { shadows: [0.74, 0.94, 1.24], highlights: [1.01, 1, 0.975], split: [0.1, 0.7], saturation: [0.78, 1.05], tone: [0.018, 0.5, 0.85, 0.9] },
  dusk: { shadows: [0.84, 0.94, 1.2], highlights: [1.07, 0.98, 0.88], split: [0.15, 0.75], saturation: [0.85, 1.05], tone: [0.012, 0.35, 0.6, 0.6] },
  day: { shadows: [0.95, 0.985, 1.08], highlights: [1.02, 0.995, 0.97], split: [0.15, 0.8], saturation: [1, 1.1], tone: [0.008, 0.3, 0.3, 0.35] },
  // By the Snow team: low sun on snow, with blue shade that keeps its detail.
  goldenHour: { shadows: [0.9, 0.965, 1.1], highlights: [1.03, 0.995, 0.95], split: [0.12, 0.7], saturation: [1.1, 1.1], tone: [0, 0.45, 0.3, 1] },
  // Copper light and teal shade. The shade keeps its detail, or the road would be lost in it.
  snowEvening: { shadows: [0.88, 1, 1.07], highlights: [1.05, 0.99, 0.92], split: [0.14, 0.68], saturation: [0.92, 1.06], tone: [0.004, 0.38, 0.35, 0.6] },
};

const TINT = { warm: [1.08, 1, 0.88], cold: [0.9, 1, 1.1] } as const;

/** The grade of the place with the look of photo mode on top. */
export function withLook(grade: Grade, look: PhotoLook): Grade {
  if (look === 'natural') return grade;
  if (look === 'mono') return { ...grade, saturation: [0, 0] };
  const [r, g, b] = TINT[look];
  const tint = (c: Grade['shadows']): Grade['shadows'] => [c[0] * r, c[1] * g, c[2] * b];
  return { ...grade, shadows: tint(grade.shadows), highlights: tint(grade.highlights) };
}
