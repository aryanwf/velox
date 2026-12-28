import type { MapId, Track, TrackPoint } from '../core/track';
import { trackPoint } from '../core/track';
import { lerpState, type FrameInfo, type GameContext } from '../core/types';

/**
 * For each map, the metres of road that one camera beside it has to itself, and how many of them lie before the camera:
 * there the picture looks back down the road, further on the camera stays behind the car. The maps draw little behind
 * the player, the snow road hardly anything. Never further than rain and mist let the cars be seen.
 */
const SHOTS: Readonly<Record<MapId, readonly [apart: number, early: number]>> = { city: [80, 24], highway: [80, 24], snow: [32, 8] };
/** The least a camera has to itself, where a bend soon hides the car. */
const SHORTEST = 20;
/** Heights in turn, metres: at the barrier, by a person, from a post. */
const HEIGHTS = [0.9, 1.7, 5.5, 1.3, 3.4] as const;
/** Where somebody drives through the place of a camera, it hangs above a lorry instead. */
const OUT_OF_REACH = 4.7;
const ROOM = 0.6;
/** Metres past the barrier that a line of sight may cross before something stands in it. */
const PAST = 1.5;
/** Metres of road in the picture around the car, and the lenses, degrees. */
const FRAMED = 9;
const LENS = [7, 58] as const;
const LENS_PORTRAIT = 88;

/** Just inside the barrier, where nothing stands in the way. */
const beside = (track: Track, at: number, side: -1 | 1) => track.edge(at, side) + side * Math.max(0.3, track.runoff - 0.5);

const EYE = trackPoint();
const CAR = trackPoint();
const ON = trackPoint();

/** Whether the straight line from a camera to a car in the middle of the road stays between the barriers. */
function sees(track: Track, at: number, x: number, s: number): boolean {
  const eye: TrackPoint = track.sample(at, EYE);
  const car = track.sample(s, CAR);
  const fromX = eye.x + Math.cos(eye.heading) * x;
  const fromZ = eye.z + Math.sin(eye.heading) * x;
  const dx = car.x - fromX;
  const dz = car.z - fromZ;
  const steps = Math.ceil(Math.hypot(dx, dz) / 4);
  for (let i = 1; i < steps; i++) {
    const px = fromX + (dx * i) / steps;
    const pz = fromZ + (dz * i) / steps;
    // Where along the road this point lies, and how far to the side.
    let along = at + ((s - at) * i) / steps;
    let off = 0;
    for (let pass = 0; pass < 2; pass++) {
      const p = track.sample(along, ON);
      along += (px - p.x) * Math.sin(p.heading) - (pz - p.z) * Math.cos(p.heading);
      off = (px - p.x) * Math.cos(p.heading) + (pz - p.z) * Math.sin(p.heading);
    }
    const room = track.runoff + PAST;
    if (off < track.edge(along, -1) - room || off > track.edge(along, 1) + room) return false;
  }
  return true;
}

interface Shot {
  readonly at: number;
  readonly side: -1 | 1;
  readonly number: number;
  /** The stretch of road, up to `to`, on which the answer is the same. */
  readonly from: number;
  readonly to: number;
}

/**
 * Which camera has the car at `s`. A camera takes its turn on one side of the road and then on the other, unless it sees
 * more of its stretch from the other; where neither sees all of it, the stretch is shared between two. Cameras are
 * numbered so that each keeps its height. A function of the track and the place alone.
 */
export function findCamera(track: Track, s: number): Shot {
  const [apart, early] = SHOTS[track.map];
  const number = Math.floor((s + early) / apart);
  let from = number * apart - early;
  const usual: -1 | 1 = number % 2 === 0 ? 1 : -1;
  for (let length = apart; ; length /= 2) {
    const at = from + Math.min(early, length * 0.4);
    let side = usual;
    let most = -1;
    for (const to of [usual, -usual] as (-1 | 1)[]) {
      const x = beside(track, at, to);
      let seen = 0;
      while (seen * 8 <= length && sees(track, at, x, from + seen * 8)) seen++;
      if (seen > most) [side, most] = [to, seen];
      if (most * 8 > length) break;
    }
    if (most * 8 > length || length / 2 < SHORTEST) return { at, side, number, from, to: from + length };
    if (s >= from + length / 2) from += length / 2;
  }
}

let last: { readonly track: Track; readonly shot: Shot } | null = null;

/** As `findCamera`, which costs too much to be asked in every frame while the car is still on the same stretch. */
export function cameraFor(track: Track, s: number): Shot {
  if (last?.track !== track || s < last.shot.from || s >= last.shot.to) last = { track, shot: findCamera(track, s) };
  return last.shot;
}

/**
 * Cameras along the road, each following the car as it goes by. A function of the place of the car alone. `passes` says
 * whether anybody ever comes through a place, so that a camera is out of the way from the start and never has to dodge.
 */
export function placeRoadside(ctx: GameContext, frame: FrameInfo, passes: (s: number, x: number, room: number) => boolean = () => false): void {
  const { camera, space, track } = ctx;
  const { player } = frame.sim;
  const { s, x } = lerpState(player, frame.alpha);
  const { at, side, number } = cameraFor(track, s);
  const across = beside(track, at, side);
  const from = { x: across, y: 0, z: space.toZ(at) };
  space.place(from);
  const usual = HEIGHTS[((number % HEIGHTS.length) + HEIGHTS.length) % HEIGHTS.length]!;
  const eye = { x: from.x, y: from.y + (usual < OUT_OF_REACH && passes(at, across, ROOM) ? OUT_OF_REACH : usual), z: from.z };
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
