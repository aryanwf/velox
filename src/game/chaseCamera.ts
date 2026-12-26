import { HERO_SPEC } from '../core/vehicleSpecs';
import { lerpState, type FrameInfo, type GameContext } from '../core/types';
import type { CameraMotion } from './simulation';

const HEIGHT = 2.4;
/** Fraction of the frame above the horizon, from the art bible. */
const HORIZON = 0.425;

/** A pure function of simulation state, so a stepped frame matches a live one. The smoothing is in Simulation.moveCamera. */
export function updateChaseCamera(ctx: GameContext, frame: FrameInfo, motion: CameraMotion): void {
  const { camera, space } = ctx;
  const { player } = frame.sim;
  const { s } = lerpState(player, frame.alpha);
  const mix = (a: number, b: number) => a + (b - a) * frame.alpha;
  const pace = Math.min(1, Math.abs(player.speed) / 78);
  const portrait = camera.aspect < 1;
  const gap = (portrait ? 5.2 : 3.5) + pace * 1.2 + mix(motion.prevPull, motion.pull);
  camera.fov = (portrait ? 60 : 50) + pace * 5 + player.boost * 3;
  camera.position.set(
    mix(motion.prevX, motion.x),
    HEIGHT + mix(motion.prevShake, motion.shake),
    space.toZ(s) + HERO_SPEC.length / 2 + gap,
  );
  const pitch = Math.atan((1 - 2 * HORIZON) * Math.tan((camera.fov * Math.PI) / 360));
  camera.rotation.set(-pitch, 0, 0);
  camera.updateProjectionMatrix();
}