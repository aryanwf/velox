import { Color, Vector3 } from 'three';
import type { LightEmitter } from '../../core/lights';
import type { GameContext } from '../../core/types';
import { LAMP, type CrossSection } from './section';

/** Lamp posts ahead of the player whose light reaches cars and trees. */
const POSTS = 4;

/**
 * The nearest lamps as real lights, for cars and trees. The road and everything else of the highway works its light out
 * by itself (glsl.ts) and ignores these.
 */
export function createLamps(ctx: GameContext, c: CrossSection, power: number): (playerS: number) => void {
  const add = (color: Color): LightEmitter =>
    ctx.lights.add({ kind: 'lamp', position: new Vector3(), color, intensity: 260 * power, range: 48, volumetric: 1, priority: 1, enabled: power > 0 });
  const median = Array.from({ length: POSTS }, () => add(new Color(1, 0.8, 0.54)));
  const verge = Array.from({ length: POSTS }, () => add(new Color(0.8, 0.92, 1)));
  return (playerS) => {
    const first = Math.floor(playerS / c.lampSpacing);
    for (let i = 0; i < POSTS; i++) {
      median[i]!.position.set(c.median + LAMP.medianArm, LAMP.height - 0.2, ctx.space.toZ((first + i) * c.lampSpacing));
      verge[i]!.position.set(c.vergeLamp, LAMP.height - 0.2, ctx.space.toZ((first + i + 0.5) * c.lampSpacing));
    }
  };
}
