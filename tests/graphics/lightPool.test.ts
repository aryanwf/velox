import { Color, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { LightRegistry, type LightEmitter } from '../../src/core/lights';
import { selectFaded, type PooledLight } from '../../src/render/lightPool';

const lamp = (z: number, priority = 1): LightEmitter => ({
  kind: 'lamp', position: new Vector3(4, 8, z), color: new Color(1, 1, 1), intensity: 300, range: 40, volumetric: 1, priority, enabled: true,
});

describe('selectFaded', () => {
  it('never changes a light abruptly while driving past a row of lamps', () => {
    const lights = new LightRegistry();
    const lamps = Array.from({ length: 30 }, (_, i) => lights.add(lamp(-i * 16)));
    const from = new Vector3(0, 2.4, 0);
    const out: PooledLight[] = [];
    let before: number[] | null = null;
    for (let z = 0; z > -200; z -= 0.5) {
      from.z = z;
      selectFaded(lights, from, 5, out);
      expect(out.length).toBe(5);
      const now = lamps.map((e) => out.find((p) => p.emitter === e)?.weight ?? 0);
      if (before) now.forEach((w, i) => expect(Math.abs(w - before![i]!)).toBeLessThan(0.2));
      before = now;
    }
  });

  it('keeps the hero lights at full strength', () => {
    const lights = new LightRegistry();
    for (let i = 0; i < 10; i++) lights.add(lamp(-i * 16));
    const hero = lights.add({ ...lamp(-5, 50), intensity: 0.1 });
    const out = selectFaded(lights, new Vector3(), 4, []);
    expect(out).toHaveLength(4);
    expect(out[0]).toEqual({ emitter: hero, weight: 1 });
  });

  it('takes the strongest as seen from the camera, and only hazy ones when asked', () => {
    const lights = new LightRegistry();
    const [far, near, clear] = [lamp(-60), lamp(-10), { ...lamp(-5), volumetric: 0 }].map((e) => lights.add(e));
    expect(selectFaded(lights, new Vector3(), 2, []).map((p) => p.emitter)).toEqual([clear, near]);
    expect(selectFaded(lights, new Vector3(), 2, [], true).map((p) => p.emitter)).toEqual([near, far]);
  });
});
