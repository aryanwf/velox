import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { PhotoCamera } from '../../src/game/photo';
import { openSession } from './openSession';

afterEach(() => void vi.unstubAllGlobals());

describe('Photo mode', () => {
  it('opens from the pause only, keeps the run where it is, and ends with it', () => {
    const { sim, session, drive } = openSession('boulevard');
    const { actions, view } = session;
    actions.start('free');
    drive(2);
    actions.photo!(true);
    expect(view.photo).toBe(false);
    actions.pause();
    actions.photo!(true);
    expect(view.photo).toBe(true);
    actions.setPhoto!({ distance: 99, tilt: 0.1, lens: Number.NaN });
    expect(view.photoCamera).toEqual({ distance: 14, lens: 38, tilt: 0.1 });
    const { s } = sim.player;
    actions.takePhoto!();
    expect(session.shot()).toBe(true);
    expect(session.shot()).toBe(false);
    drive(1);
    expect(sim.player.s).toBe(s);
    actions.resume();
    expect(view.photo).toBe(false);
    actions.pause();
    expect(view.photo).toBe(false);
  });

  it('keeps the car in the picture, and itself above the road and between the walls', () => {
    const track = loadTrack('copperyard');
    const { sim } = openSession('copperyard');
    sim.reset(1, { s: 200, x: 2, speed: 0, traffic: 0 });
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    const space = new RoadSpace(track);
    space.follow(200);
    const photo = new PhotoCamera(new EventTarget(), { distance: 6, lens: 38, tilt: 0 });
    for (const distance of [2.9, 14]) for (const lens of [14, 80]) for (const lift of [-1, 0, 1]) {
      for (let yaw = 0; yaw < 6.2; yaw += 0.4) {
        Object.assign(photo.settings, { distance, lens });
        photo.place({ camera, space, track } as unknown as GameContext, { time: 0, dt: 0, alpha: 1, sim } as FrameInfo, yaw, lift);
        camera.updateMatrixWorld();
        const seen = new Vector3(sim.player.x, 0.6, space.toZ(200)).project(camera);
        expect(Math.hypot(seen.x, seen.y), `${distance} ${lens} ${lift} ${yaw}`).toBeLessThan(0.05);
        expect(camera.position.y).toBeGreaterThan(0.2);
        const side = camera.position.x < 0 ? -1 : 1;
        expect(Math.abs(camera.position.x)).toBeLessThan(Math.abs(track.edge(200, side)) + track.runoff + 2);
      }
    }
  });
});
