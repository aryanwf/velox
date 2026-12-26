import type { Color, Object3D, Texture, Vector3 } from 'three';
import type { GameContext, WorldModule } from './types';

/**
 * How a map plugs into the game. See docs/MAPS.md.
 * The city needs none of this: without an environment, render uses its own looks.
 */

export interface MapSun {
  /** Unit vector from the ground towards the sun, in render space. The map turns it with the road every frame. */
  readonly direction: Vector3;
  readonly color: Color;
  intensity: number;
}

export interface MapShadows {
  /** Metres ahead of the player covered by each cascade, near to far. Fixed for the life of the page. */
  readonly reach: readonly number[];
  readonly mapSize: number;
  /** Width of the soft edge, metres on the ground. */
  readonly softness: number;
}

export interface MapFog {
  readonly color: Color;
  /** As THREE.FogExp2. */
  density: number;
  /** Tint of the fog when looking towards the sun. */
  readonly sunColor: Color;
}

/** Which grade the output pass applies. */
export type MapGrade = 'neon' | 'goldenHour' | 'winterNight';

/** Written by the map in update(), read by render in the same frame. */
export interface MapEnvironment {
  /** Replaces the gradient dome. The map adds it to the scene itself; null keeps the dome. */
  readonly sky: Object3D | null;
  /** Prefiltered (PMREM) light from the sky for every standard material. */
  readonly light: Texture | null;
  lightIntensity: number;
  /** Turn of the sky about +Y, radians. It follows the heading of the road, so the sun stays in one place on the map. */
  skyTurn: number;
  readonly sun: MapSun;
  /** Null: no shadow maps are allocated and no shader pays for them. */
  readonly shadows: MapShadows | null;
  readonly fog: MapFog;
  exposure: number;
  readonly grade: MapGrade;
  /** Height of the mirror plane in render space, or null while nothing in view reflects. Null skips the mirror pass. */
  mirrorY: number | null;
  /** 0..1 rain and wet road. */
  readonly rain: number;
  readonly wetness: number;
}

export interface MapModule extends WorldModule {
  /** Null: render uses its own looks, as in the city. */
  readonly environment: MapEnvironment | null;
}

/** What each map's entry file exports. It is imported on demand, so that a map's code and assets load only when it is played. */
export interface MapEntry {
  /** Resolves when everything needed for a complete first frame has loaded. */
  createMap(ctx: GameContext, progress: (share: number) => void): Promise<MapModule>;
}
