import type { CameraView } from '../core/preferences';
import type { Track } from '../core/track';
import type { VehicleModelId } from '../core/vehicleConfig';
import { PLAYER_ATTACH, PLAYER_SPECS } from '../core/vehicleSpecs';
import { lerpState, type FrameInfo, type GameContext, type Vec3 } from '../core/types';
import { SHORTEST, smooth } from './followRoom';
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

/** Metres past the barrier the camera may go when it swings around the car, and the closest it then comes to the middle of the car. */
const OVER_BARRIER = 1.5;
const CLOSEST = 3.2;

/** Metres higher when a lorry leaves hardly any room behind the car. */
const LOOKING_DOWN = 1.9;
/** And degrees wider, for the same reason. */
const WIDER = 16;

/** Behind the car, further away and higher. */
const FAR = { gap: 2.6, height: 0.75 };

/** Cameras fixed to the car: the eye in vehicle space, the field of view, and how far it looks down, radians. */
const MOUNTED = {
  cockpit: { fov: 62, down: 0.05 },
  hood: { fov: 60, down: 0.055 },
  bumper: { fov: 62, down: 0.01 },
} as const;
type Mounted = keyof typeof MOUNTED;

/** Metres from the nose to the camera at the bumper. */
export const NOSE = 0.05;

/** Where the camera sits on a car, in its own space. */
export function eyeOf(model: VehicleModelId, view: Mounted): Vec3 {
  const { length, height } = PLAYER_SPECS[model];
  if (view === 'hood') return [0, height + 0.04, -0.35];
  if (view === 'bumper') return [0, 0.44, -length / 2 - NOSE];
  return (model in PLAYER_ATTACH ? PLAYER_ATTACH[model as keyof typeof PLAYER_ATTACH] : PLAYER_ATTACH.h7).cockpit;
}
const NEAR = 0.3;
/** Close enough for the dashboard. */
const NEAR_MOUNTED = 0.06;

export interface Looking {
  readonly view: CameraView;
  /** The car it looks at or sits in. */
  readonly model: VehicleModelId;
  /** Radians around the car and -1..1 down or up, from LookAround. */
  readonly yaw: number;
  readonly lift: number;
  readonly back: boolean;
  /** Metres that the car's body sits below its factory height, and the cameras fixed to it with it. */
  readonly drop?: number;
  /** Metres that the camera at the bumper goes back, from roomAtNose. */
  readonly retreat?: number;
  /** Metres by which the arm behind the car has to be shorter for a lorry, by its direction, length and height. */
  readonly room?: (turn: number, arm: number, height: number) => number;
}

/** Metres between a car at `x` and the farthest place for a camera on one side of it, before the houses. */
export const sideRoom = (track: Track, x: number, s: number, side: -1 | 1): number => side * (track.edge(s, side) - x) + track.runoff + OVER_BARRIER;

/** Smallest distance to the tail at which the whole rear of the car and some road below it are in the frame. */
export function closestGap(fov: number, height: number): number {
  const half = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan((1 - 2 * HORIZON) * half);
  return height / Math.tan(pitch + Math.atan(half * (1 - 2 * ROAD_BELOW)));
}

/**
 * A function of simulation state and of where the player looks, so a stepped frame matches a live one. The smoothing is
 * in Simulation.moveCamera.
 */
export function updateCamera(ctx: GameContext, frame: FrameInfo, motion: CameraMotion, comfort: { shake: number; fov: number }, looking: Looking): void {
  const { view } = looking;
  const mounted = view !== 'chase' && view !== 'far';
  ctx.camera.near = mounted ? NEAR_MOUNTED : NEAR;
  if (mounted) mount(ctx, frame, motion, comfort, looking, view);
  else chase(ctx, frame, motion, comfort, looking);
  ctx.camera.updateProjectionMatrix();
}

/** Rides along on the car and leans with it, but only partly, as a head does. */
function mount(ctx: GameContext, frame: FrameInfo, motion: CameraMotion, comfort: { shake: number; fov: number }, looking: Looking, view: Mounted): void {
  const { fov, down } = MOUNTED[view];
  const eye = eyeOf(looking.model, view);
  const { camera, space } = ctx;
  const { player, feel } = frame.sim;
  const { s, x, yaw } = lerpState(player, frame.alpha);
  const mix = (a: number, b: number) => a + (b - a) * frame.alpha;
  camera.fov = fov + (camera.aspect < 1 ? 14 : 0) + 9 * feel.speed * TUNING.cameraFov * comfort.fov;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // Pressed into the seat on the throttle, forward on the brakes.
  const [ex, ey, ez] = [eye[0], eye[1], eye[2] + 0.05 * feel.accel + (view === 'bumper' ? (looking.retreat ?? 0) : 0)];
  camera.position.set(
    x + ex * cos + ez * sin,
    ey + player.bob - (looking.drop ?? 0) - Math.sin(player.pitch) * ez - Math.sin(player.roll) * ex + 0.35 * mix(motion.prevShake, motion.shake) * comfort.shake,
    space.toZ(s) - ex * sin + ez * cos,
  );
  const into = space.place({ x: 0, y: 0, z: space.toZ(s + 14) });
  const aside = looking.yaw + (looking.back ? Math.PI : 0);
  const ahead = Math.max(0, Math.cos(aside));
  camera.rotation.set((player.pitch * 0.6 - down + Math.atan(ctx.track.sample(s).grade)) * Math.cos(aside) + looking.lift * 0.5, yaw + aside - 0.3 * into * ahead, -player.roll * 0.45, 'YXZ');
}

function chase(ctx: GameContext, frame: FrameInfo, motion: CameraMotion, comfort: { shake: number; fov: number }, looking: Looking): void {
  const { camera, space } = ctx;
  const { player, feel } = frame.sim;
  const { s } = lerpState(player, frame.alpha);
  const mix = (a: number, b: number) => a + (b - a) * frame.alpha;
  const view = camera.aspect < 1 ? PORTRAIT : LANDSCAPE;
  const { speed } = feel;
  camera.fov = view.fov + (view.widen * speed + view.widenLate * speed * speed) * TUNING.cameraFov * comfort.fov;
  const far = looking.view === 'far';
  const usual = view.height + (far ? FAR.height : 0) - view.drop * speed;
  const gap = Math.max(closestGap(camera.fov, usual), view.gap + (far ? FAR.gap : 0) + view.stretch * speed + mix(motion.prevPull, motion.pull));
  // Down to the height of the bumper, or up over the roof.
  let height = looking.lift < 0 ? usual + (usual - 0.38) * looking.lift : usual + 3.4 * looking.lift;
  // Swings around the middle of the car, so that the tail stays in the frame in a slide.
  const around = looking.yaw + (looking.back ? Math.PI : 0);
  /** 0 in the usual place .. 1 when looking at the car from elsewhere. */
  let away = Math.min(1, 1 - Math.cos(around) + 2 * Math.abs(looking.lift));
  const yaw = mix(motion.prevYaw, motion.yaw) + around;
  const midX = mix(motion.prevX, motion.x);
  let arm = PLAYER_SPECS[looking.model].length / 2 + gap;
  // Between the houses there is less room beside the car than behind it.
  const side = Math.sin(yaw) < 0 ? -1 : 1;
  const room = sideRoom(ctx.track, midX, s - Math.cos(yaw) * arm, side);
  const across = Math.abs(Math.sin(yaw)) * arm;
  if (across > room) arm = Math.max(Math.min(CLOSEST, arm), (arm * room) / across);
  // A lorry right behind: closer, a little higher, and looking down, so that the own car stays in the picture.
  // It lags behind, and the arm may have become shorter since, as beside a wall.
  const cut = Math.min(looking.room?.(yaw, arm, height) ?? 0, Math.max(0, arm - SHORTEST));
  const short = cut > 0 ? Math.min(1, cut / Math.max(0.1, arm - SHORTEST)) : 0;
  arm -= cut;
  height += LOOKING_DOWN * smooth(short);
  away = Math.max(away, Math.min(1, 1.3 * short));
  camera.fov += WIDER * smooth(short);
  // On a slope the camera climbs and tilts with the road.
  const behind = { x: 0, y: 0, z: space.toZ(s - Math.cos(yaw) * arm) };
  space.place(behind);
  const grade = ctx.track.sample(s).grade;
  camera.position.set(
    midX + Math.sin(yaw) * arm,
    behind.y + height + mix(motion.prevShake, motion.shake) * comfort.shake,
    space.toZ(s) + Math.cos(yaw) * arm,
  );
  const pitch = Math.atan((1 - 2 * HORIZON) * Math.tan((camera.fov * Math.PI) / 360));
  // Looks into the bend.
  const into = -0.45 * space.place({ x: 0, y: 0, z: space.toZ(s + 16) });
  const down = pitch * (1 - away) + Math.atan((height - 0.75) / arm) * away;
  camera.rotation.set(-down + Math.atan(grade) * Math.cos(around), yaw + into * (1 - away), 0, 'YXZ');
}
