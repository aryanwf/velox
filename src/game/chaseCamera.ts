import { HERO_SPEC } from '../core/vehicleSpecs';
import { lerpState, type FrameInfo, type GameContext } from '../core/types';
import type { CameraMotion } from './simulation';
import { TUNING } from './tuning';

/** Fraction of the frame above the horizon, from the art bible. */
const HORIZON = 0.425;
/** Share of the frame that is always road below the car, also under full braking. */
const ROAD_BELOW = 0.055;

interface View {
  readonly fov: number;
  /** Degrees added on the way to full speed; the square term makes the last part the strongest. */
  readonly widen: number;
  readonly widenLate: number;
  /** Metres behind the tail, and how many more at full speed. */
  readonly gap: number;
  readonly stretch: number;
  readonly height: number;
  /** Metres lower at full speed: the road rushes by closer. */
  readonly drop: number;
}

/** Between 210 and 140 km/h the car fills about 46 to 57 % of a portrait and 20 to 25 % of a landscape frame. */
const PORTRAIT: View = { fov: 56, widen: 14, widenLate: 6, gap: 5.2, stretch: 1.1, height: 2.55, drop: 0.65 };
const LANDSCAPE: View = { fov: 52, widen: 8, widenLate: 7, gap: 4.65, stretch: 0.8, height: 2.3, drop: 0.45 };

/** Smallest distance to the tail at which the whole rear of the car and some road below it are in the frame. */
export function closestGap(fov: number, height: number): number {
  const half = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan((1 - 2 * HORIZON) * half);
  return height / Math.tan(pitch + Math.atan(half * (1 - 2 * ROAD_BELOW)));
}

/** A pure function of simulation state, so a stepped frame matches a live one. The smoothing is in Simulation.moveCamera. */
export function updateChaseCamera(ctx: GameContext, frame: FrameInfo, motion: CameraMotion, comfort: { shake: number; fov: number }): void {
  const { camera, space } = ctx;
  const { player, feel } = frame.sim;
  const { s } = lerpState(player, frame.alpha);
  const mix = (a: number, b: number) => a + (b - a) * frame.alpha;
  const view = camera.aspect < 1 ? PORTRAIT : LANDSCAPE;
  const { speed } = feel;
  camera.fov = view.fov + (view.widen * speed + view.widenLate * speed * speed) * TUNING.cameraFov * comfort.fov;
  const height = view.height - view.drop * speed;
  const gap = Math.max(closestGap(camera.fov, height), view.gap + view.stretch * speed + mix(motion.prevPull, motion.pull));
  // Swings around the middle of the car, so that the tail stays in the frame in a slide.
  const yaw = mix(motion.prevYaw, motion.yaw);
  const arm = HERO_SPEC.length / 2 + gap;
  // On a slope the camera climbs and tilts with the road.
  const behind = { x: 0, y: 0, z: space.toZ(s - arm) };
  space.place(behind);
  const grade = ctx.track.sample(s).grade;
  camera.position.set(
    mix(motion.prevX, motion.x) + Math.sin(yaw) * arm,
    behind.y + height + mix(motion.prevShake, motion.shake) * comfort.shake,
    space.toZ(s) + Math.cos(yaw) * arm,
  );
  const pitch = Math.atan((1 - 2 * HORIZON) * Math.tan((camera.fov * Math.PI) / 360));
  // Looks into the bend.
  const into = -0.45 * space.place({ x: 0, y: 0, z: space.toZ(s + 16) });
  camera.rotation.set(-pitch + Math.atan(grade), yaw + into, 0, 'YXZ');
  camera.updateProjectionMatrix();
}
