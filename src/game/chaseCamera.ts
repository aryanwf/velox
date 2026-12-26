import { HERO_SPEC } from '../core/vehicleSpecs';
import { lerpState, type FrameInfo, type GameContext } from '../core/types';

const HEIGHT = 2.4;
/** Fraction of the frame above the horizon, from the art bible. */
const HORIZON = 0.425;

/** A pure function of simulation state, so a stepped frame matches a live one. Put any smoothing in the simulation. */
export function updateChaseCamera(ctx: GameContext, frame: FrameInfo): void {
  const { camera, space } = ctx;
  const { player } = frame.sim;
  const { s, x } = lerpState(player, frame.alpha);
  const pace = Math.min(1, player.speed / 78);
  const portrait = camera.aspect < 1;
  const gap = (portrait ? 5.2 : 3.5) + pace * 1.2;
  camera.fov = (portrait ? 60 : 50) + pace * 5;
  camera.position.set(x * 0.9, HEIGHT, space.toZ(s) + HERO_SPEC.length / 2 + gap);
  const pitch = Math.atan((1 - 2 * HORIZON) * Math.tan((camera.fov * Math.PI) / 360));
  camera.rotation.set(-pitch, 0, 0);
  camera.updateProjectionMatrix();
}
