import { HERO_SPEC } from '../core/vehicleSpecs';
import { lerpState, type FrameInfo, type GameContext } from '../core/types';
import type { CameraMotion } from './simulation';
import { TUNING } from './tuning';

const HEIGHT = 2.55;
/** Metres lower at full speed: the road rushes by closer. */
const DROP = 0.65;
/** Sized so that the car fills 46-57 % of a portrait and 22-28 % of a landscape frame between 210 and 140 km/h. */
const PORTRAIT = { fov: 56, gap: 5.2, stretch: 1.1, widen: 14 };
const LANDSCAPE = { fov: 46, gap: 4.1, stretch: 1, widen: 17 };

/** Fraction of the frame above the horizon, from the art bible. */
const HORIZON = 0.425;

/** A pure function of simulation state, so a stepped frame matches a live one. The smoothing is in Simulation.moveCamera. */
export function updateChaseCamera(ctx: GameContext, frame: FrameInfo, motion: CameraMotion, comfort: { shake: number; fov: number }): void {
  const { camera, space } = ctx;
  const { player } = frame.sim;
  const { s } = lerpState(player, frame.alpha);
  const mix = (a: number, b: number) => a + (b - a) * frame.alpha;
  const { feel } = frame.sim;
  const portrait = camera.aspect < 1;
  const view = portrait ? PORTRAIT : LANDSCAPE;
  const speed = feel.speed;
  const wide = (view.widen * speed + 6 * speed * speed + 5 * feel.boost) * TUNING.cameraFov * comfort.fov;
  const gap = view.gap + view.stretch * speed + mix(motion.prevPull, motion.pull);
  camera.fov = view.fov + wide;
  camera.position.set(
    mix(motion.prevX, motion.x),
    HEIGHT - DROP * speed + mix(motion.prevShake, motion.shake) * comfort.shake,
    space.toZ(s) + HERO_SPEC.length / 2 + gap,
  );
  const pitch = Math.atan((1 - 2 * HORIZON) * Math.tan((camera.fov * Math.PI) / 360));
  // Looks into the bend.
  const ahead = { x: 0, y: 0, z: space.toZ(s + 16) };
  camera.rotation.set(-pitch, -0.45 * space.place(ahead), 0, 'YXZ');
  camera.updateProjectionMatrix();
}