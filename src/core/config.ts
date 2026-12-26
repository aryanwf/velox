/** Metres, seconds, radians. Y up, travel is towards -Z, +X is right. See docs/ARCHITECTURE.md. */
export const SIM_DT = 1 / 120;


/** Three lanes, one way: all ground traffic drives away from the camera. */
const LANE_WIDTH = 4;

export const ROAD = {
  laneWidth: LANE_WIDTH,
  /** Lane centres, left to right. */
  lanes: [-LANE_WIDTH, 0, LANE_WIDTH] as readonly number[],
  /** Kerb face: three lanes plus a 0.5 m shoulder each side. */
  halfWidth: 6.5,
  kerbHeight: 0.15,
  sidewalkWidth: 3.5,
  /** Building fronts must stay at |x| >= this. */
  buildingLine: 10,
  /** Minimum clearance for anything spanning the road. */
  clearance: 5.5,
} as const;

export const CHUNK_LENGTH = 64;
/** World-space texture periods must divide this, or they pop when the origin shifts. */
export const ORIGIN_STEP = 1024;

export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export interface QualitySettings {
  readonly name: QualityName;
  readonly pixelRatioCap: number;
  readonly msaa: number;
  /** Planar reflection target size relative to the drawing buffer. */
  readonly reflectionScale: number;
  readonly drawDistance: number;
  /** 0..1 multiplier for world prop density. */
  readonly propDensity: number;
  readonly maxDynamicLights: number;
  readonly maxVolumetricLights: number;
  readonly rainDrops: number;
}
