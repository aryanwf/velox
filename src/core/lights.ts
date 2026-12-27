import type { Color, Vector3 } from 'three';

/**
 * A light source as data. The render module turns the most important ones into real lights
 * (fixed-size pool, so shaders never recompile) and into volumetric glow.
 */
export interface LightEmitter {
  /** Shape of the glow in haze: a lamp shines down in a cone, a sign glows all around, vehicle lights stay close to the car. */
  readonly kind: 'lamp' | 'sign' | 'vehicle';
  /** Render space on the straight street; the bend is added by render. Owners update it when they move or on 'origin:shift'. */
  readonly position: Vector3;
  readonly color: Color;
  /** Candela, as THREE.PointLight. Street lamp about 300, sign about 80. */
  intensity: number;
  /** Cut-off distance in metres. */
  range: number;
  /** 0..1 contribution to volumetric haze. */
  volumetric: number;
  /** Multiplies the importance score; the hero car uses more than 1. */
  priority: number;
  enabled: boolean;
}

export class LightRegistry {
  private readonly emitters = new Set<LightEmitter>();

  add(emitter: LightEmitter): LightEmitter {
    this.emitters.add(emitter);
    return emitter;
  }

  remove(emitter: LightEmitter): void {
    this.emitters.delete(emitter);
  }

  get size(): number {
    return this.emitters.size;
  }

  /** Every emitter, switched off ones too, in the order they were added. */
  all(): Iterable<LightEmitter> {
    return this.emitters;
  }
}
