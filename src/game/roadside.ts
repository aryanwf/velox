import { lerpState, type FrameInfo, type GameContext } from '../core/types';

/** Metres between two cameras beside the road, and how far before the next one the picture changes. Close enough that rain and mist do not hide the cars. */
const APART = 80;
const EARLY = 32;
/** Heights in turn, metres: at the barrier, by a person, from a post. */
const HEIGHTS = [0.9, 1.7, 5.5, 1.3, 3.4] as const;
/** Where somebody drives through the place of a camera, it hangs above a lorry instead. */
const OUT_OF_REACH = 4.7;
const ROOM = 0.6;
/** Metres of road in the picture around the car, and the lenses, degrees. */
const FRAMED = 9;
const LENS = [7, 58] as const;
const LENS_PORTRAIT = 88;

/**
 * Cameras along the road, each following the car as it goes by. A function of the place of the car alone. `passes` says
 * whether anybody ever comes through a place, so that a camera is out of the way from the start and never has to dodge.
 */
export function placeRoadside(ctx: GameContext, frame: FrameInfo, passes: (s: number, x: number, room: number) => boolean = () => false): void {
  const { camera, space, track } = ctx;
  const { player } = frame.sim;
  const { s, x } = lerpState(player, frame.alpha);
  const number = Math.floor((s + EARLY) / APART);
  const at = number * APART + 14;
  const side = number % 2 === 0 ? 1 : -1;
  // Just inside the barrier, where nothing stands in the way.
  const beside = track.edge(at, side) + side * Math.max(0.3, track.runoff - 0.5);
  const from = { x: beside, y: 0, z: space.toZ(at) };
  space.place(from);
  const usual = HEIGHTS[((number % HEIGHTS.length) + HEIGHTS.length) % HEIGHTS.length]!;
  const eye = { x: from.x, y: from.y + (usual < OUT_OF_REACH && passes(at, beside, ROOM) ? OUT_OF_REACH : usual), z: from.z };
  const [dx, dy, dz] = [x - eye.x, 0.6 + player.bob - eye.y, space.toZ(s) - eye.z];
  const flat = Math.hypot(dx, dz);
  camera.near = 0.2;
  // A narrow picture needs a wider lens for the same car.
  const narrow = Math.min(1, camera.aspect);
  camera.fov = Math.min(narrow < 1 ? LENS_PORTRAIT : LENS[1], Math.max(LENS[0], (2 * Math.atan(FRAMED / 2 / Math.max(1, flat) / narrow) * 180) / Math.PI));
  camera.position.set(eye.x, eye.y, eye.z);
  camera.rotation.set(Math.atan2(dy, flat), Math.atan2(-dx, -dz), 0, 'YXZ');
  camera.updateProjectionMatrix();
}
