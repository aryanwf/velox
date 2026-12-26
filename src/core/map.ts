import type { MapEnvironment } from './environment';
import type { GameContext, WorldModule } from './types';

/**
 * How a map plugs into the game. See docs/MAPS.md. Which maps exist is MapId in track.ts.
 * The city needs none of this: without an environment, render uses its own looks.
 */
export interface MapModule extends WorldModule {
  /** Handed to RenderModule.setEnvironment. Null: render uses its own looks, as in the city. */
  readonly environment: MapEnvironment | null;
}

/** What each map's entry file exports. It is imported on demand, so that a map's code and assets load only when it is played. */
export interface MapEntry {
  /** Resolves when everything needed for a complete first frame has loaded. */
  createMap(ctx: GameContext, progress: (share: number) => void): Promise<MapModule>;
}
