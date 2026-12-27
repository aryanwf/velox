import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { PLAYER_SPECS, TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { updateCamera } from '../../src/game/chaseCamera';
import type { Body } from '../../src/game/contact';
import { FollowingRoom, tooLong } from '../../src/game/followRoom';
import { openSession } from './openSession';

const track = loadTrack('varnmoor');
const S = 900;
const DT = 1 / 60;

/** Drives a vehicle around the standing car of the player, and films it. `path` gives its bumper-to-bumper distance behind, and its place across. */
function film(name: string, seconds: number, path: (t: number) => readonly [behind: number, x: number], { view = 'chase', aspect = 16 / 9, speed = 0 } = {}) {
  const { sim } = openSession('varnmoor');
  sim.reset(1, { s: S, x: 0, speed: 0, traffic: 0 });
  sim.feel.speed = speed;
  const v = TRAFFIC_SPECS.find((o) => o.name === name)!;
  const h7 = PLAYER_SPECS.h7;
  const camera = new PerspectiveCamera(60, aspect, 0.1, 1000);
  const space = new RoadSpace(track);
  space.follow(S);
  const following = new FollowingRoom();
  const out = { inside: -Infinity, step: 0, turn: 0, hidden: 0, moved: 0, places: [] as number[] };
  let usual: Vector3 | null = null;
  let last: { at: Vector3; pitch: number } | null = null;
  for (let t = 0; t < seconds; t += DT) {
    const [behind, x] = path(t);
    const body = { s: S - (h7.length + v.length) / 2 - behind, x, yaw: 0, speed: 0, vx: 0, yawRate: 0, mass: v.mass, inertia: 1, halfLength: v.length / 2, halfWidth: v.width / 2 } as Body;
    const others = [{ body: sim.dynamics as Body, height: 1.6 }, { body, height: v.height }];
    const room = (turn: number, arm: number, height: number) => following.update(DT, tooLong(track, sim.dynamics, others, turn, arm, height));
    updateCamera({ camera, space, track } as unknown as GameContext, { time: t, dt: DT, alpha: 1, sim } as FrameInfo, sim.camera, { shake: 0, fov: 1 }, { view: view as 'chase', room, model: 'h7', yaw: 0, lift: 0, back: false });
    camera.updateMatrixWorld();
    const at = camera.position.clone();
    const { ahead, right } = track.relative(sim.dynamics, body, { ahead: 0, right: 0, turn: 0 });
    const deep = Math.min(body.halfLength - Math.abs(space.toZ(S) - at.z - ahead), body.halfWidth - Math.abs(at.x - right), v.height - at.y);
    out.inside = Math.max(out.inside, deep);
    // The roof, the bonnet and the back of the roof. From right above the tail, the tail itself may leave the picture.
    for (const [y, z] of [[1.1, 0], [0.9, 1.1], [0.8, 0.8 - h7.length / 2]] as const) {
      const seen = new Vector3(0, y, space.toZ(S) + z).project(camera);
      out.hidden = Math.max(out.hidden, Math.abs(seen.x), Math.abs(seen.y));
    }
    if (last) {
      out.step = Math.max(out.step, at.distanceTo(last.at) / DT);
      out.turn = Math.max(out.turn, Math.abs(camera.rotation.x - last.pitch) / DT);
    }
    last = { at, pitch: camera.rotation.x };
    usual ??= at;
    out.moved = Math.max(out.moved, at.distanceTo(usual));
    out.places.push(at.z);
  }
  return out;
}

describe('The camera behind the car in traffic', () => {
  for (const view of ['chase', 'far']) for (const aspect of [16 / 9, 9 / 16]) {
    it(`moves in when a lorry closes up, and keeps the own car in the picture: ${view}, ${aspect > 1 ? 'landscape' : 'portrait'}`, () => {
      for (const name of ['lorry', 'bus']) for (const speed of [0, 1]) {
        // From 30 m to 0.6 m at 6 m/s, a while there, and away again.
        const { inside, step, turn, hidden } = film(name, 14, (t) => [t < 9 ? Math.max(0.6, 30 - 6 * t) : 0.6 + 4 * (t - 9), 0], { view, aspect, speed });
        expect(inside, name).toBeLessThan(-0.05);
        expect(hidden, name).toBeLessThan(1);
        expect(step, name).toBeLessThan(9);
        // It stops dead behind the car here.
        expect(turn, name).toBeLessThan(2.6);
        // Braking as traffic does.
        const calm = film(name, 12, (t) => [0.8 + 24 * Math.exp(-t / 1.8), 0], { view, aspect, speed });
        expect(calm.turn, name).toBeLessThan(1.2);
        expect(calm.step, name).toBeLessThan(5);
      }
    });
  }

  it('does not move at all for one that passes alongside, nor for cars right behind', () => {
    for (const view of ['chase', 'far']) for (const speed of [0, 1]) {
      expect(film('lorry', 8, (t) => [20 - 7 * t, 3.6], { view, speed }).moved).toBe(0);
      for (const name of ['coupe', 'sedan', 'police']) expect(film(name, 3, () => [0.4, 0], { view, speed }).moved).toBe(0);
    }
  });

  it('looks over the roof of one that touches the tail', () => {
    for (const name of ['lorry', 'bus', 'van']) {
      const { inside, hidden } = film(name, 6, (t) => [Math.max(-0.1, 8 - 3 * t), 0]);
      expect(inside, name).toBeLessThan(-0.05);
      expect(hidden, name).toBeLessThan(1);
    }
  });

  it('comes in gently when a lorry cuts in behind', () => {
    const { inside, step, turn } = film('lorry', 6, (t) => [2, Math.max(0, 3.6 - 1.8 * t)]);
    expect(inside).toBeLessThan(-0.05);
    expect(step).toBeLessThan(14);
    expect(turn).toBeLessThan(3);
  });

  it('does not pump while a lorry follows at a distance that changes', () => {
    const { places } = film('lorry', 20, (t) => [2.5 + 1.2 * Math.sin((2 * Math.PI * t) / 1.5), 0]);
    const later = places.slice(8 * 60);
    // The lorry moves back and forth by 2.4 m.
    expect(Math.max(...later) - Math.min(...later)).toBeLessThan(0.9);
  });
});
