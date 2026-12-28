import type { Vector3 } from 'three';
import type { LightEmitter, LightRegistry } from '../core/lights';

/** Emitters above this priority belong to the hero: they always get a slot and never fade. */
const RESERVED_PRIORITY = 1;

export interface PooledLight {
  emitter: LightEmitter;
  /** 0..1, reaches 0 before the emitter gives up its slot. */
  weight: number;
}

/** The strongest emitters found so far, strongest first; of equal ones, the one added first leads. */
class Ranking {
  readonly emitters: LightEmitter[] = [];
  scores = new Float64Array(33);
  count = 0;
  private room = 0;

  start(room: number): void {
    this.count = 0;
    this.room = room;
    if (room > this.scores.length) this.scores = new Float64Array(room);
  }

  add(emitter: LightEmitter, score: number): void {
    const { emitters, scores, room } = this;
    let i = this.count;
    if (i < room) this.count++;
    else if (room > 0 && score > scores[room - 1]!) i = room - 1;
    else return;
    for (; i > 0 && scores[i - 1]! < score; i--) {
      emitters[i] = emitters[i - 1]!;
      scores[i] = scores[i - 1]!;
    }
    emitters[i] = emitter;
    scores[i] = score;
  }
}

// Used by one selection at a time, and kept, so that selecting allocates nothing.
const reserved = new Ranking();
const others = new Ranking();

function put(out: PooledLight[], i: number, emitter: LightEmitter, weight: number): void {
  const slot = out[i];
  if (slot) {
    slot.emitter = emitter;
    slot.weight = weight;
  } else out.push({ emitter, weight });
}

/**
 * The strongest `max` emitters, faded by how far they are above the first one left out. Two emitters that
 * trade places have equal scores and so weight 0, which means nothing pops. There is no state between frames.
 */
export function selectFaded(
  lights: LightRegistry,
  from: Vector3,
  max: number,
  out: PooledLight[],
  onlyVolumetric = false,
): PooledLight[] {
  reserved.start(max);
  // One more than can be shown: the first one left out sets the fade.
  others.start(max + 1);
  for (const e of lights.all()) {
    if (!e.enabled || (onlyVolumetric && !(e.volumetric > 0))) continue;
    const score = (e.priority * e.intensity) / (25 + e.position.distanceToSquared(from));
    (e.priority > RESERVED_PRIORITY ? reserved : others).add(e, score);
  }
  let count = 0;
  for (; count < reserved.count; count++) put(out, count, reserved.emitters[count]!, 1);
  const free = max - count;
  const cutoff = others.count > free ? others.scores[free]! : 0;
  for (let i = 0; i < others.count && count < max; i++, count++) {
    const t = cutoff > 0 ? Math.min(1, Math.max(0, others.scores[i]! / cutoff - 1)) : 1;
    put(out, count, others.emitters[i]!, t * t * (3 - 2 * t));
  }
  out.length = count;
  return out;
}
