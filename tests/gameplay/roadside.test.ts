import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CHUNK_LENGTH, ROAD, SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { MAP_OFFERS } from '../../src/core/maps';
import { RoadSpace } from '../../src/core/space';
import { trackPoint, type MapId, type Track } from '../../src/core/track';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { neutral } from '../../src/game/controls';
import { Recording, Replay } from '../../src/game/replay';
import { cameraFor, findCamera, placeRoadside } from '../../src/game/roadside';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import { VIEW } from '../../src/world/highway/section';

/**
 * Metres behind the player that a map is sure to draw what stands beside the road: a chunk of the city (world/index.ts),
 * the motorway's strips (highway/section.ts), and the trees of the snow road (shared/conifers, snow/roadside.ts).
 */
const BEHIND: Record<MapId, number> = { city: CHUNK_LENGTH, highway: VIEW.behind, snow: 14 };
/** The same for the ground itself, which on the snow road reaches a little further (world/snow/ground.ts). */
const GROUND: Record<MapId, number> = { ...BEHIND, snow: 24 };

/** Offsets at which something stands on the two sides: fronts in the city, the first trees elsewhere. */
function walls(track: Track, s: number): readonly [number, number] {
  if (track.map === 'city') return [-ROAD.buildingLine, ROAD.buildingLine];
  if (track.map === 'snow') return [track.edge(s, -1) - track.runoff - 0.8, track.edge(s, 1) + track.runoff + 0.8];
  // The motorway's forest begins 9.5 m off the paving, on the left beyond the other carriageway.
  const far = track.oncomingLanes().at(-1);
  return [(far === undefined ? track.edge(s, -1) : far - 3) - 9.5, track.edge(s, 1) + 9.5];
}

/** Where a point of the map lies along the road, looked for near `s`. */
function onRoad(track: Track, x: number, z: number, s: number): { s: number; x: number } {
  const p = trackPoint();
  let best = s;
  let least = Infinity;
  for (const [step, reach] of [[8, 96], [1, 8]] as const) {
    const around = best;
    for (let at = around - reach; at <= around + reach; at += step) {
      track.sample(at, p);
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < least) [least, best] = [d, at];
    }
  }
  track.sample(best, p);
  return { s: best, x: (x - p.x) * Math.cos(p.heading) + (z - p.z) * Math.sin(p.heading) };
}

/** Records a drive over the whole route and watches it from beside the road. Returns shares of the time. */
function watch(id: string) {
  const track = loadTrack(id);
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  sim.reset(1, { s: 0, speed: 20, traffic: 0 });
  sim.mode = 'playing';
  const recording = new Recording(sim);
  recording.clear();
  while (sim.player.s < track.length - (track.closed ? 0 : 60) && sim.time < 590) {
    sim.step(SIM_DT, neutral(), true);
    recording.record();
  }
  const replay = new Replay(sim, recording);
  replay.start();
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  const space = new RoadSpace(track);
  const ctx = { camera, space, track } as unknown as GameContext;
  const passes = (s: number, x: number, room: number) => recording.passes(s, x, room, (a, b) => a - b);
  const car = new Vector3();
  const here = trackPoint();
  let frames = 0;
  let seen = 0;
  let empty = 0;
  let bare = 0;
  for (let t = 0.1; t < recording.seconds; t += 0.1) {
    replay.step(0.1);
    const { s, x } = sim.player;
    space.follow(s);
    placeRoadside(ctx, { time: 0, dt: 0, alpha: 1, sim } as FrameInfo, passes);
    camera.updateMatrixWorld();
    car.set(x, 0.6, space.toZ(s)).project(camera);
    // The camera is placed in the player's frame; this takes it back to the map.
    track.sample(s, here);
    const [sin, cos] = [Math.sin(here.heading), Math.cos(here.heading)];
    const toMap = (right: number, ahead: number) => [here.x + cos * right + sin * ahead, here.z + sin * right - cos * ahead] as const;
    const [cx, cz] = toMap(camera.position.x, space.toZ(s) - camera.position.z);
    const [px, pz] = toMap(x, 0);
    const far = Math.hypot(px - cx, pz - cz);
    const at = (metres: number, from: number) => onRoad(track, cx + ((px - cx) * metres) / far, cz + ((pz - cz) * metres) / far, from);
    const open = (metres: number, from: number) => {
      const point = at(metres, from);
      const [left, right] = walls(track, point.s);
      return { ...point, open: point.x > left && point.x < right };
    };
    let visible = Math.abs(car.x) < 1 && Math.abs(car.y) < 1 && car.z < 1;
    let along = s;
    for (let metres = far - 3; visible && metres > 2; metres -= 3) {
      const point = open(metres, along);
      along = point.s;
      visible = point.open;
    }
    // What stands behind the car in the middle of the picture: the first thing the line of sight meets beyond it.
    let met = s;
    let stopped = false;
    for (let metres = far + 3; !stopped && metres < far + 300; metres += 3) {
      const point = open(metres, met);
      met = point.s;
      stopped = !point.open || met < s - BEHIND[track.map];
    }
    frames++;
    if (visible) seen++;
    // A camera that the car has left too far behind has no ground before it.
    if (at(0, s).s < s - GROUND[track.map] - 1) bare++;
    // Looking forwards there is always more road and land ahead.
    if (met < s - BEHIND[track.map]) empty++;
  }
  return { seen: seen / frames, empty: empty / frames, bare: bare / frames, frames };
}

const ROUTES = MAP_OFFERS.filter((map) => map.shipped).flatMap((map) => map.routes.map(([id]) => id));

describe('The cameras beside the road, over a whole drive', () => {
  it.each(ROUTES)('have the car in the picture with something behind it: %s', (id) => {
    const { seen, empty, bare, frames } = watch(id);
    const share = (part: number) => `${(part * 100).toFixed(1)}%`;
    console.log(`${id}: car in the picture ${share(seen)}, empty horizon behind ${share(empty)}, no ground in front ${share(bare)}, ${frames} frames`);
    expect(frames).toBeGreaterThan(300);
    expect(seen).toBeGreaterThan(0.95);
    expect(empty).toBeLessThan(0.05);
    expect(bare).toBeLessThan(0.01);
  }, 120_000);
});

describe('The camera of a stretch', () => {
  it('is remembered without changing the choice: forwards, after a rewind and on another road', () => {
    const tracks = ROUTES.map(loadTrack);
    const differ: string[] = [];
    let kept = 0;
    let asked = 0;
    let before: unknown = null;
    const ask = (track: Track, s: number) => {
      const shot = cameraFor(track, s);
      const fresh = findCamera(track, s);
      if (shot.at !== fresh.at || shot.side !== fresh.side || shot.number !== fresh.number) differ.push(`${track.id} at ${s}`);
      if (shot === before) kept++;
      before = shot;
      asked++;
    };
    tracks.forEach((track, i) => {
      const other = tracks[(i + 1) % tracks.length]!;
      let s = -30;
      for (let step = 1; step <= 2000; step++) {
        ask(track, (s += 0.7));
        // A rewind takes the car back, past the start of the stretch or not.
        if (step % 200 === 0) for (let back = 0; back < 60; back++) ask(track, (s -= 1.3));
        // The same place on another road.
        if (step % 131 === 0) ask(other, s);
      }
    });
    expect(differ).toEqual([]);
    expect(kept / asked).toBeGreaterThan(0.9);
  }, 120_000);
});
