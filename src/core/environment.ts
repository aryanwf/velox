import { Color, Vector3, type Object3D, type Texture } from 'three';

/**
 * What a map tells render about its light and air: the render profile. The map creates one object, hands it to
 * RenderModule.setEnvironment once, and changes it in place in update(); render reads it in the same frame.
 * Without one, render uses its own looks, as in the city.
 */
export interface MapEnvironment {
  /** Stands in for the gradient dome. The map adds it to the scene itself; null keeps the dome. */
  sky: Object3D | null;
  /** Prefiltered (PMREM) light from the sky for every standard material, or null for the plain hemisphere light. */
  light: Texture | null;
  lightIntensity: number;
  /** Turn of the sky's light about +Y, radians, so that the sun stays in one place while the road turns. */
  skyTurn: number;
  readonly sun: MapSun;
  /** Null: no shadow maps are allocated and no shader pays for them. Fixed for the life of the page. */
  readonly shadows: MapShadows | null;
  readonly fog: MapFog;
  /** Multiplies the light in the scene before tone mapping. */
  exposure: number;
  /** Which colour grade finishes the picture. */
  grade: GradeName;
  /** Light scattered in the air around lamps. Left out: the thick haze of the city. */
  readonly haze?: MapHaze;
  readonly precipitation: MapPrecipitation;
  /** 0 dry .. 1 soaked: puddles, darker surfaces, spray. */
  wetness: number;
  /** 0 day .. 1 night: headlights, and the share of street lamps and signs that are on. */
  night: number;
  /** Height of the mirror plane in render space, or null while nothing in view reflects, which skips the mirror pass. */
  mirrorY: number | null;
  /** Set by a map that turns its mirror on along the way, so that it is made with the first picture, while loading. */
  mirrorAhead?: boolean;
}

export interface MapSun {
  /** From the ground towards the sun, in render space. The map turns it with the road. Render normalises it. */
  readonly direction: Vector3;
  readonly color: Color;
  /** 0 for none, as on a rainy night. */
  intensity: number;
  /** 0..1 visible shafts between trees and buildings. */
  shafts: number;
}

export interface MapShadows {
  /** Metres ahead of the player that each cascade reaches, near to far. At most 4. */
  readonly reach: readonly number[];
  readonly mapSize: number;
  /** Width of the soft edge, metres on the ground. */
  readonly softness: number;
}

export interface MapFog {
  readonly color: Color;
  /** As THREE.FogExp2. */
  density: number;
  /** Tint when looking towards the sun. */
  readonly sunColor: Color;
}

export interface MapHaze {
  /** Fraction of light lost per metre at road level, and the same for the thin layer lying on the road. */
  readonly haze: number;
  readonly mist: number;
  /** Brightness of the cone around each lamp. */
  readonly scatter: number;
}

export interface MapPrecipitation {
  kind: 'none' | 'rain' | 'snow';
  /** 0..1 normal, up to 1.6 for a storm. */
  amount: number;
}

/** 'neon' is the rainy night of the city. */
export type GradeName = 'neon' | 'clearNight' | 'dusk' | 'day' | 'goldenHour' | 'snowEvening';

/** A neutral clear day. Pass what differs. */
export function createEnvironment(changes: Partial<MapEnvironment> = {}): MapEnvironment {
  return {
    sky: null,
    light: null,
    lightIntensity: 1,
    skyTurn: 0,
    sun: { direction: new Vector3(-0.4, 0.7, 0.4), color: new Color(1, 0.96, 0.9), intensity: 3, shafts: 0 },
    shadows: null,
    fog: { color: new Color(0.6, 0.7, 0.8), density: 0.002, sunColor: new Color(1, 0.9, 0.75) },
    exposure: 1,
    grade: 'day',
    precipitation: { kind: 'none', amount: 0 },
    wetness: 0,
    night: 0,
    mirrorY: null,
    ...changes,
  };
}
