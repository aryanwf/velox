import type { Vector3 } from 'three';
import type { LightEmitter, LightRegistry } from '../core/lights';

/** Emitters above this priority belong to the hero: they always get a slot and never fade. */
const RESERVED_PRIORITY = 1;

export interface PooledLight {
  emitter: LightEmitter;
  /** 0..1, reaches 0 before the emitter gives up its slot. */
  weight: number;
}

const score = (e: LightEmitter, from: Vector3) => (e.priority * e.intensity) / (25 + e.position.distanceToSquared(from));

/**
 * The strongest `max` emitters, faded by how far they are above the first one left out. Two emitters that
 * trade places have equal scores and so weight 0, which means nothing pops. There is no state between frames.
 */
export function selectFaded(
  lights: LightRegistry,
  from: Vector3,
  max: number,
  scratch: LightEmitter[],
  out: PooledLight[],
  onlyVolumetric = false,
): PooledLight[] {
  lights.select(from, Infinity, scratch, onlyVolumetric);
  let count = 0;
  const push = (emitter: LightEmitter, weight: number) => {
    const slot = out[count];
    if (slot) {
      slot.emitter = emitter;
      slot.weight = weight;
    } else out.push({ emitter, weight });
    count++;
  };
  for (const e of scratch) if (e.priority > RESERVED_PRIORITY && count < max) push(e, 1);
  const free = max - count;
  let seen = 0;
  let cutoff = 0;
  for (const e of scratch) if (e.priority <= RESERVED_PRIORITY && seen++ === free) cutoff = score(e, from);
  for (const e of scratch) {
    if (e.priority > RESERVED_PRIORITY) continue;
    if (count >= max) break;
    const t = cutoff > 0 ? Math.min(1, Math.max(0, score(e, from) / cutoff - 1)) : 1;
    push(e, t * t * (3 - 2 * t));
  }
  out.length = count;
  return out;
}
