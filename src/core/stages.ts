import type { Material, Mesh } from 'three';

export type Stage = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const MAX_STAGE: Stage = 6;

export const STAGE_LABELS: Readonly<Record<Stage, string>> = {
  0: 'Flat',
  1: 'Procedural instancing',
  2: 'PBR textures',
  3: 'Planar reflections',
  4: 'Emissive bloom',
  5: 'Volumetric light',
  6: 'Color grading',
};

export interface StageFeatures {
  readonly detail: boolean;
  readonly textures: boolean;
  readonly reflections: boolean;
  readonly bloom: boolean;
  readonly volumetrics: boolean;
  readonly grade: boolean;
  /** Stages 0-3 are blue dusk with the lights off. */
  readonly night: boolean;
  readonly rain: boolean;
}

export function stageFeatures(stage: Stage): StageFeatures {
  return {
    detail: stage >= 1,
    textures: stage >= 2,
    reflections: stage >= 3,
    bloom: stage >= 4,
    volumetrics: stage >= 5,
    grade: stage >= 6,
    night: stage >= 4,
    rain: stage >= 5,
  };
}

export function toStage(value: number): Stage {
  return Math.min(MAX_STAGE, Math.max(0, Math.round(Number.isFinite(value) ? value : MAX_STAGE))) as Stage;
}

/**
 * Stage-dependent geometry is chosen by camera layer mask, never by toggling `visible`,
 * because a wipe draws two stages in one frame.
 */
export const LAYER = {
  /** Every stage, reflected. */
  SHARED: 0,
  /** Stage 0 only: the blocky versions. */
  FLAT: 1,
  /** Stages 1-6, reflected. */
  DETAIL: 2,
  /** Stages 1-6, left out of the mirror pass: small or low props. */
  DETAIL_NO_REFLECT: 3,
  /** Every stage, never reflected: road, markings, sidewalk tops. */
  GROUND: 4,
  /** Stages 5-6, never reflected: rain, spray, road mist. */
  FX: 5,
  /** Mirror pass only: cheap stand-ins for distant signs. */
  REFLECTION_ONLY: 6,
  /** Stage 1 only: the hero's in-between model. */
  STAGE1: 7,
  /** Stages 2-6, reflected: the final hero car. */
  FULL: 8,
  /** Seen by the sun only: cheap stand-ins that cast the shadow of something drawn in more detail. */
  SHADOW_ONLY: 9,
} as const;

export function layerMask(stage: Stage, pass: 'main' | 'mirror'): number {
  const bit = (n: number) => 1 << n;
  let mask = bit(LAYER.SHARED);
  mask |= stage === 0 ? bit(LAYER.FLAT) : bit(LAYER.DETAIL);
  if (stage === 1) mask |= bit(LAYER.STAGE1);
  if (stage >= 2) mask |= bit(LAYER.FULL);
  if (pass === 'mirror') return mask | bit(LAYER.REFLECTION_ONLY);
  mask |= bit(LAYER.GROUND);
  if (stage >= 1) mask |= bit(LAYER.DETAIL_NO_REFLECT);
  if (stageFeatures(stage).rain) mask |= bit(LAYER.FX);
  return mask;
}

/** `clay` is stage 1 (untextured) and falls back to `pbr`; `flat` is stage 0 and falls back to `clay`. */
export interface StageMaterialSet {
  readonly flat?: Material;
  readonly clay?: Material;
  readonly pbr: Material;
}

/** Swaps materials for objects drawn in more than one look. Applied by the render module before each pass. */
export class StageMaterials {
  private readonly bindings = new Map<Mesh, StageMaterialSet>();

  bind(mesh: Mesh, set: StageMaterialSet): () => void {
    this.bindings.set(mesh, set);
    mesh.material = set.pbr;
    return () => this.bindings.delete(mesh);
  }

  apply(stage: Stage): void {
    for (const [mesh, set] of this.bindings) mesh.material = pickMaterial(set, stage);
  }
}

export function pickMaterial(set: StageMaterialSet, stage: Stage): Material {
  if (stage >= 2) return set.pbr;
  const clay = set.clay ?? set.pbr;
  return stage === 1 ? clay : (set.flat ?? clay);
}
