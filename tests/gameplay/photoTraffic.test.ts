import { PerspectiveCamera } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import type { Body } from '../../src/game/contact';
import { PhotoCamera } from '../../src/game/photo';
import { placeRoadside } from '../../src/game/roadside';
import { openSession } from './openSession';

const track = loadTrack('varnmoor');
const S = 900;
const spec = (name: string) => TRAFFIC_SPECS.find((v) => v.name === name)!;
const obstacle = (name: string, ds: number, x: number, yaw = 0) => {
  const v = spec(name);
  return { body: { s: S + ds, x, yaw, speed: 0, vx: 0, yawRate: 0, mass: v.mass, inertia: 1, halfLength: v.length / 2, halfWidth: v.width / 2 } as Body, height: v.height };
};

/** Every way round the car in small steps. Tells how deep the camera is in somebody, and the largest step it makes. */
function around(others: ReturnType<typeof obstacle>[], distance: number, lift: number) {
  const { sim } = openSession('varnmoor');
  sim.reset(1, { s: S, x: 0, speed: 0, traffic: 0 });
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  const space = new RoadSpace(track);
  space.follow(S);
  const photo = new PhotoCamera(new EventTarget(), { distance, lens: 38, tilt: 0 });
  const all = [{ body: sim.dynamics as Body, height: 1.6 }, ...others];
  let inside = 0;
  let step = 0;
  let last: number[] | null = null;
  let far = 0;
  for (let yaw = 0; yaw <= 2 * Math.PI + 0.02; yaw += 0.01) {
    photo.place({ camera, space, track } as unknown as GameContext, { time: 0, dt: 0, alpha: 1, sim } as FrameInfo, yaw, lift, sim.dynamics, all);
    const { x, y, z } = camera.position;
    for (const { body, height } of others) {
      // The road is nearly straight here; the margin of the camera is larger than its bend.
      const { ahead, right, turn } = track.relative(sim.dynamics, body, { ahead: 0, right: 0, turn: 0 });
      const [dx, ds] = [x - sim.player.x - right, space.toZ(S) - z - ahead];
      const [sin, cos] = [Math.sin(body.yaw - turn), Math.cos(body.yaw - turn)];
      const deep = Math.min(body.halfLength - Math.abs(ds * cos - dx * sin), body.halfWidth - Math.abs(ds * sin + dx * cos), height - y);
      inside = Math.max(inside, deep + 0.15);
    }
    if (last) step = Math.max(step, Math.hypot(x - last[0]!, y - last[1]!, z - last[2]!));
    last = [x, y, z];
    far = Math.max(far, Math.hypot(x - sim.player.x, z - space.toZ(S)));
  }
  return { inside, step, far };
}

const DENSE = [obstacle('coupe', 9, 0.3), obstacle('suv', -7.5, -0.4), obstacle('lorry', 3, 3.6), obstacle('van', -2, -3.6), obstacle('bus', -14, 3.7), obstacle('sedan', 7, -3.5, 0.3)];
const CRASH = [obstacle('coupe', 4.62, 0.2, 0.2), obstacle('suv', -4.72, -0.3), obstacle('lorry', 2, 2.32), obstacle('van', 0.5, -2.08)];

describe('Photo mode in traffic', () => {
  it.each([['dense traffic', DENSE], ['a pile-up', CRASH]] as const)('never ends up in another car and never jumps, all the way round: %s', (_, others) => {
    for (const distance of [2.9, 6, 14]) for (const lift of [-1, 0, 0.35, 1]) {
      const { inside, step } = around([...others], distance, lift);
      expect(inside, `inside at ${distance} m, lift ${lift}`).toBeLessThanOrEqual(0.0001);
      // A hundredth of a radian. On an empty road the camera moves up to 14 cm for that.
      expect(step, `step at ${distance} m, lift ${lift}`).toBeLessThan(0.35);
    }
  });

  it('keeps its distance where there is room, and looks over the roofs from above', () => {
    expect(around([], 14, 0).far).toBeGreaterThan(7);
    expect(around([obstacle('coupe', 9, 0)], 6, 1).far).toBeCloseTo(around([], 6, 1).far, 5);
  });
});

describe('Cameras beside the road', () => {
  it('hang higher where somebody drives through them, and stay as they are otherwise', () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ version: 5, reputation: 5000 }), setItem: () => {} });
    const { sim, session, drive } = openSession('copperyard');
    session.actions.enter!({ modeId: 'race', eventId: 'copperyard-dash', difficultyId: 'steady' } as Parameters<NonNullable<typeof session.actions.enter>>[0]);
    session.actions.launch!();
    drive(16);
    session.actions.finish();
    session.actions.replay!(true);
    const { x } = sim.player;
    expect(session.passes(sim.player.s, x, 0.6)).toBe(true);
    expect(session.passes(sim.player.s + 3, x + 40, 0.6)).toBe(false);
    const road = loadTrack('copperyard');
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    const space = new RoadSpace(road);
    space.follow(sim.player.s);
    const height = (passes: boolean) => {
      placeRoadside({ camera, space, track: road } as unknown as GameContext, { time: 0, dt: 0, alpha: 1, sim } as FrameInfo, () => passes);
      return camera.position.y;
    };
    expect(height(true)).toBeGreaterThan(4.3);
    expect(height(false)).toBeLessThanOrEqual(height(true) + 1);
    vi.unstubAllGlobals();
  }, 60_000);
});
