import { Color, Vector3 } from 'three';
import type { LightEmitter } from '../../core/lights';
import type { GameContext } from '../../core/types';
import { inTunnel } from './landmarks';
import { LAMP, LAMPLIGHT, type CrossSection } from './section';

/** Lamp posts ahead of the player whose light reaches cars and trees. */
const POSTS = 4;

/**
 * The nearest lamps as real lights, for cars and trees. The road and everything else of the highway works its light out
 * by itself (glsl.ts) and ignores these.
 */
export function createLamps(ctx: GameContext, c: CrossSection, power: number): (playerS: number) => void {
  const add = (color: Color): LightEmitter =>
    ctx.lights.add({ kind: 'lamp', position: new Vector3(), color, intensity: LAMPLIGHT.strength * power, range: 48, volumetric: 1, priority: 1, enabled: power > 0 });
  const median = Array.from({ length: POSTS }, () => add(new Color(...LAMPLIGHT.median)));
  const verge = Array.from({ length: POSTS }, () => add(new Color(...LAMPLIGHT.verge)));
  /** In the tunnel they become its ceiling lamps, which are lower and weaker. */
  const place = (lamp: LightEmitter, x: number, s: number) => {
    const inside = inTunnel(ctx.track.wrap(s));
    lamp.position.set(inside ? (c.inner + x) / 2 : x, inside ? 5.9 : LAMP.height - 0.2, ctx.space.toZ(s));
    lamp.intensity = (inside ? 80 : LAMPLIGHT.strength) * power;
    lamp.volumetric = inside ? 0 : 1;
  };
  return (playerS) => {
    const first = Math.floor(playerS / c.lampSpacing);
    for (let i = 0; i < POSTS; i++) {
      place(median[i]!, c.median + LAMP.medianArm, (first + i) * c.lampSpacing);
      place(verge[i]!, c.vergeLamp, (first + i + 0.5) * c.lampSpacing);
    }
  };
}
