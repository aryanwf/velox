import { Color, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { LightRegistry, type LightEmitter } from '../../src/core/lights';
import { Rng } from '../../src/core/rng';
import { selectFaded, type PooledLight } from '../../src/render/lightPool';
import { longDrive } from '../longDrive';

/** The choice as it was made before: everything sorted, with the score worked out again for each comparison. */
function sortedChoice(emitters: readonly LightEmitter[], from: Vector3, max: number, onlyVolumetric: boolean): PooledLight[] {
  const score = (e: LightEmitter) => (e.priority * e.intensity) / (25 + e.position.distanceToSquared(from));
  const all = emitters.filter((e) => e.enabled && (!onlyVolumetric || e.volumetric > 0)).sort((a, b) => score(b) - score(a));
  const out: PooledLight[] = [];
  for (const e of all) if (e.priority > 1 && out.length < max) out.push({ emitter: e, weight: 1 });
  const free = max - out.length;
  let seen = 0;
  let cutoff = 0;
  for (const e of all) if (e.priority <= 1 && seen++ === free) cutoff = score(e);
  for (const e of all) {
    if (e.priority > 1) continue;
    if (out.length >= max) break;
    const t = cutoff > 0 ? Math.min(1, Math.max(0, score(e) / cutoff - 1)) : 1;
    out.push({ emitter: e, weight: t * t * (3 - 2 * t) });
  }
  return out;
}

describe('the choice of lights', () => {
  it('is that of sorting them all, through a long drive', () => {
    const drive = longDrive();
    const rng = new Rng(7);
    const lights = new LightRegistry();
    /** In the order of the registry. */
    const emitters: LightEmitter[] = [];
    const add = (position: Vector3, priority: number, intensity: number, volumetric: number) => {
      const emitter: LightEmitter = { kind: 'lamp', position, color: new Color(), intensity, range: 40, volumetric, priority, enabled: true };
      emitters.push(lights.add(emitter));
      return emitter;
    };
    // Rows of equal lamps on both sides, so that many are exactly as strong as each other, and signs of every strength.
    for (let s = 0; s < 1600; s += 16) {
      for (const x of [-8, 8]) add(new Vector3(x, 8, -s), 1, 300, 1);
      // Two lamps on one post are exactly as strong as each other from anywhere.
      add(new Vector3(-8, 8, -s), 1, 300, 1);
      if (s % 48 === 0) add(new Vector3(rng.range(-10, 10), rng.range(3, 9), -s), rng.pick([0.5, 1]), rng.pick([0, 80, 80, 200]), rng.pick([0, 0.5]));
    }
    // The hero's own, more than the smallest pool has room for.
    const own = [0, 1, 2, 3, 4, 5].map((i) => add(new Vector3(), i < 4 ? 50 : 1.5, 40, i % 2));

    const out = [0, 1, 4, 8, 24, 32].map((max) => ({ max, all: [] as PooledLight[], hazy: [] as PooledLight[] }));
    const camera = new Vector3();
    let compared = 0;
    for (const { frame: { sim }, index } of drive.frames()) {
      const z = drive.space.toZ(sim.player.s);
      camera.set(sim.player.x, 2.4, z + 6);
      // In pairs at the same place, so that they tie too.
      own.forEach((e, i) => e.position.set(sim.player.x + Math.floor(i / 2) - 1, 1, z - (i % 2 === 0 ? 0 : 0.5 * Math.floor(i / 4))));
      if (index % 7 === 0) rng.pick(emitters).enabled = rng.chance(0.7);
      if (index % 113 === 0) {
        const gone = emitters.splice(rng.int(40), 1)[0]!;
        lights.remove(gone);
        emitters.push(lights.add(gone));
      }
      if (index % 3 !== 0) continue;
      for (const pool of out) {
        for (const [chosen, onlyVolumetric] of [[pool.all, false], [pool.hazy, true]] as const) {
          selectFaded(lights, camera, pool.max, chosen, onlyVolumetric);
          const wanted = sortedChoice(emitters, camera, pool.max, onlyVolumetric);
          expect(chosen.length).toBe(wanted.length);
          wanted.forEach(({ emitter, weight }, i) => {
            expect(chosen[i]!.emitter).toBe(emitter);
            expect(chosen[i]!.weight).toBe(weight);
          });
          compared++;
        }
      }
    }
    expect(compared).toBeGreaterThan(10_000);
  });
});
