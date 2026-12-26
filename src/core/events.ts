import type { Stage } from './stages';

export interface GameEvents {
  'stage:changed': { from: Stage; to: Stage };
  'game:started': Record<string, never>;
  'game:reset': { seed: number };
  /** `impact` is the closing speed in m/s. */
  'game:crash': { impact: number; x: number; s: number };
  'game:nearMiss': { trafficId: number; gap: number; combo: number };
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
