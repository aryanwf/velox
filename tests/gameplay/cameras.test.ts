import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/events';
import { CAMERA_VIEWS, type CameraView } from '../../src/core/preferences';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext } from '../../src/core/types';
import type { VehicleModelId } from '../../src/core/vehicleConfig';
import { updateCamera } from '../../src/game/chaseCamera';
import { LookAround } from '../../src/game/lookAround';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

const track = loadTrack('copperyard');

/** The camera beside a standing car, with the car in view space. */
function look(view: CameraView, { yaw = 0, lift = 0, back = false, x = 0, s = 200, model = 'h7' as VehicleModelId, drop = 0 } = {}) {
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  sim.reset(1, { s, x, speed: 0, traffic: 0 });
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  const space = new RoadSpace(track);
  space.follow(s);
  updateCamera({ camera, space, track } as unknown as GameContext, { time: 0, dt: 0, alpha: 1, sim } as FrameInfo, sim.camera, { shake: 1, fov: 1 }, { view, model, drop, yaw, lift, back });
  camera.updateMatrixWorld();
  const car = new Vector3(sim.player.x, 0.6, space.toZ(s));
  return { camera, sim, car, seen: car.clone().project(camera), distance: camera.position.distanceTo(car) };
}

describe('Looking around', () => {
  it('turns with a drag over the instruments, not in a menu, and swings back once the car moves', () => {
    const surface = new EventTarget();
    const looking = new LookAround(surface as Window);
    const send = (type: string, clientX: number, menu = false) => {
      const event = Object.assign(new Event(type, { cancelable: true }), { clientX, clientY: 0, pointerId: 1 });
      Object.defineProperty(event, 'target', { value: { closest: () => (menu ? {} : null) } });
      surface.dispatchEvent(event);
      return event;
    };
    const drag = (menu: boolean) => {
      send('pointerdown', 0, menu);
      send('pointermove', 200, menu);
      send('pointerup', 200, menu);
    };
    drag(true);
    looking.update(0, 0, 0, false);
    expect(looking.yaw).toBe(0);
    expect(send('mousedown', 0, true).defaultPrevented).toBe(false);
    drag(false);
    looking.update(0.1, 0, 0, false);
    expect(Math.abs(looking.yaw)).toBeGreaterThan(1);
    expect(send('mousedown', 0).defaultPrevented).toBe(true);
    for (let t = 0; t < 6; t += 0.05) looking.update(0.1 + t, 0, 0, true);
    expect(looking.yaw).toBe(0);
  });
});

describe('Cameras', () => {
  it('keeps the car in the frame all the way round, high and low', () => {
    for (const view of ['chase', 'far'] as const) {
      for (let yaw = 0; yaw < 2 * Math.PI; yaw += 0.3) {
        for (const lift of [-1, 0, 1]) {
          const { seen, distance, camera } = look(view, { yaw, lift });
          expect(Math.abs(seen.x), `${view} ${yaw} ${lift}`).toBeLessThan(0.6);
          expect(Math.abs(seen.y), `${view} ${yaw} ${lift}`).toBeLessThan(0.95);
          expect(seen.z).toBeLessThan(1);
          expect(distance).toBeGreaterThan(2.9);
          expect(camera.position.y).toBeGreaterThan(0.2);
        }
      }
    }
  });

  it('stays between the walls, also for a car at the edge of the road', () => {
    for (const x of [-3, 3]) {
      for (let yaw = 0; yaw < 2 * Math.PI; yaw += 0.2) {
        const { camera, sim } = look('far', { yaw, x });
        const side = camera.position.x < 0 ? -1 : 1;
        const wall = Math.abs(track.edge(200, side)) + track.runoff;
        // Never closer than the car needs, so a car against the wall may be seen from just past it.
        expect(Math.abs(camera.position.x)).toBeLessThan(Math.max(wall + 2, Math.abs(sim.player.x) + 3.3));
      }
    }
  });

  it('sits on the car in the other views, at the place of each car, and looks back when asked', () => {
    for (const model of ['h7', 'hatch'] as const) {
      for (const view of CAMERA_VIEWS.slice(2)) {
        const front = new Vector3();
        look(view, { model }).camera.getWorldDirection(front);
        const { camera, distance } = look(view, { model, back: true });
        const behind = new Vector3();
        camera.getWorldDirection(behind);
        expect(distance).toBeLessThan(3);
        expect(front.z).toBeLessThan(-0.9);
        expect(behind.z).toBeGreaterThan(0.9);
      }
    }
    expect(look('cockpit', { model: 'hatch' }).camera.position.y).toBeGreaterThan(look('cockpit').camera.position.y + 0.1);
  });
});

describe('A lowered car', () => {
  it('takes the cameras that are fixed to it down with it, and no other', () => {
    for (const view of CAMERA_VIEWS) {
      const height = (drop: number) => look(view, { drop }).camera.position.y;
      expect(height(0) - height(0.045), view).toBeCloseTo(view === 'chase' || view === 'far' ? 0 : 0.045);
    }
  });
});
