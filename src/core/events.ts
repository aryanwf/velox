import type { Stage } from './stages';

export interface GameEvents {
  'stage:changed': { from: Stage; to: Stage };
  'game:started': Record<string, never>;
  'game:reset': { seed: number };
  /** `impact` is the closing speed in m/s. */
  'game:crash': { impact: number; x: number; s: number };
  /**
   * Every step in which the player or a crashing car touches something. `impact` is the closing speed and
   * `slide` the scraping speed, m/s. `player` tells whether the hero is involved.
   */
  'game:contact': { impact: number; slide: number; x: number; s: number; player: boolean };
  /**
   * A car has knocked over a cone of the motorway's works: which, on which lap, and how it flies off (m/s along the
   * road, across it and up). `impact` is the speed of the hit.
   */
  'game:cone': { cone: number; lap: number; vs: number; vx: number; vy: number; s: number; x: number; impact: number; player: boolean };
  /** A driver uses the horn after a near miss or behind a slow player. */
  'game:honk': { trafficId: number; x: number; s: number };
  'game:nearMiss': { trafficId: number; gap: number; combo: number };
  /** A drift combo is safe; `times` is its multiplier. */
  'game:banked': { times: number };
  /**
   * Objects have been taken into use, or given up with `userData.cold`. Render sends what may be needed to the graphics
   * card at once, so that nothing is first uploaded during a race.
   */
  'scene:changed': Record<string, never>;
  /** Add `dz` to any cached render-space z. */
  'origin:shift': { dz: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private readonly handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler<never>);
    return () => set.delete(handler as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.handlers.get(type)?.forEach((h) => (h as Handler<E[K]>)(payload));
  }
}
