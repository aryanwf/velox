import type { GradeName } from '../core/environment';
import type { Stage } from '../core/stages';
import type { Haze } from './volumetrics';

/** Everything about the environment that depends on the stage. Post effects are switched in pipeline.ts. */
export interface StageLook extends Haze {
  readonly skyTop: number;
  readonly skyHorizon: number;
  readonly fogColor: number;
  readonly fogDensity: number;
  readonly hemi: number;
  readonly sun: number;
  /** Multiplier on the LightRegistry pool. */
  readonly lamps: number;
  readonly emissive: number;
  readonly night: number;
  readonly wetness: number;
  readonly reflection: number;
  readonly ripple: number;
  readonly rain: number;
  readonly roadRoughness: number;
  readonly exposure: number;
  /** Display colour that black turns into. */
  readonly lift: readonly [number, number, number];
  readonly grade: GradeName;
  /** 0 clear .. 1 overcast, and how many stars show between the clouds. */
  readonly cover: number;
  readonly stars: number;
}

const FLAT: StageLook = {
  skyTop: 0x1d3a5c, skyHorizon: 0x3f8296, fogColor: 0x3f8296, fogDensity: 0.0004,
  hemi: 2.4, sun: 1.2, lamps: 0, emissive: 0.2, night: 0,
  wetness: 0, reflection: 0, ripple: 0, rain: 0, roadRoughness: 1, exposure: 1,
  haze: 0, mist: 0, scatter: 0, lift: [0, 0, 0], grade: 'neon', cover: 0, stars: 0,
};

const DUSK: StageLook = {
  ...FLAT, skyTop: 0x2c4562, skyHorizon: 0x6a7f90, fogColor: 0x66747f, fogDensity: 0.0055,
  hemi: 2, sun: 0.5, emissive: 0.08, roadRoughness: 0.95,
};

const NIGHT: StageLook = {
  ...DUSK, skyTop: 0x10161c, skyHorizon: 0x1a1d20, fogColor: 0x14171a, fogDensity: 0.004,
  hemi: 0.3, sun: 0.05, lamps: 1, emissive: 1, night: 1, wetness: 1, reflection: 1, roadRoughness: 0.8,
};

/** Haze and rain, not graded yet. */
export const HAZE: StageLook = {
  ...NIGHT, skyTop: 0x16222a, skyHorizon: 0x2a3034, fogColor: 0x20211f, fogDensity: 0.0015, ripple: 1, rain: 1,
  haze: 0.0075, mist: 0.01, scatter: 0.0022,
};

export const STAGE_LOOKS: Readonly<Record<Stage, StageLook>> = {
  0: FLAT,
  1: DUSK,
  2: DUSK,
  3: { ...DUSK, wetness: 1, reflection: 1, roadRoughness: 0.8 },
  4: { ...NIGHT, hemi: 0.45, exposure: 0.75 },
  5: { ...HAZE, exposure: 0.42, lift: [0.18, 0.145, 0.13] },
  6: { ...HAZE, exposure: 0.62 },
};
