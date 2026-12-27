import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { placeRoadside } from '../../src/game/roadside';
import { openSession } from './openSession';

afterEach(() => void vi.unstubAllGlobals());

const enter = (opened: ReturnType<typeof openSession>, eventId: string) =>
  opened.session.actions.enter!({ modeId: 'race', eventId, difficultyId: 'steady' } as Parameters<NonNullable<typeof opened.session.actions.enter>>[0]);

describe('Replay', () => {
  it('shows the race again where everybody was, and puts the present back afterwards', () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ version: 5, reputation: 5000 }), setItem: () => {} });
    const opened = openSession('lantern-mile');
    const { sim, session, drive } = opened;
    const { actions, view } = session;
    enter(opened, 'lantern-cup');
    actions.launch!();
    const cars = () => [sim.player, ...sim.rivals].map(({ s, x, yaw, speed }) => [s, x, yaw, speed]);
    const seen: number[][][] = [];
    for (let i = 0; i < 24; i++) {
      seen.push(cars());
      drive(0.5);
    }
    actions.replay!(true);
    expect(view.replay).toBeNull();
    actions.finish();
    expect(view.results!.replay).toBe(true);
    drive(1);
    const present = JSON.stringify([cars(), sim.time, sim.player.wheels, sim.player.rpm]);
    actions.replay!(true);
    expect(view.replay!.of).toBeGreaterThan(11);
    for (let i = 1; i < 23; i++) {
      for (let n = 0; n < 60; n++) expect(session.replaying(1 / 120)).toBe(true);
      cars().forEach(([s, x, yaw, speed], k) => {
        const [ds, dx, dyaw, dspeed] = seen[i]![k] as [number, number, number, number];
        // The recording is fifteen times a second, and starts one step into the race.
        expect(Math.abs(s! - ds), `car ${k} at ${i / 2} s`).toBeLessThan(0.8);
        expect(Math.abs(x! - dx)).toBeLessThan(0.15);
        expect(Math.abs(yaw! - dyaw)).toBeLessThan(0.08);
        expect(Math.abs(speed! - dspeed)).toBeLessThan(1);
      });
    }
    const { now } = view.replay!;
    actions.setReplay!({ paused: true });
    session.replaying(0.1);
    expect(view.replay!.now).toBe(now);
    actions.setReplay!({ paused: false, speed: 0.5 });
    session.replaying(0.1);
    expect(view.replay!.now).toBeCloseTo(now + 0.05);
    actions.replay!(false);
    expect(view.replay).toBeNull();
    expect(JSON.stringify([cars(), sim.time, sim.player.wheels, sim.player.rpm])).toBe(present);
    expect(session.replaying(1 / 120)).toBe(false);
  }, 60_000);

  it('leaves out what was rewound, and ends when another race starts', () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ version: 5, reputation: 5000 }), setItem: () => {} });
    const opened = openSession('boulevard');
    const { sim, session, drive } = opened;
    enter(opened, 'boulevard-sprint');
    session.actions.launch!();
    drive(10);
    for (let n = 0; n < 200; n++) session.rewinding(true);
    for (let n = 0; n < 60 && session.rewinding(false); n++);
    const { time } = sim;
    expect(time).toBeLessThan(9);
    drive(2);
    session.actions.finish();
    session.actions.replay!(true);
    expect(Math.abs(session.view.replay!.of - (time + 2))).toBeLessThan(0.3);
    session.actions.restart();
    expect(session.view.replay).toBeNull();
    expect(session.view.session?.modeId).toBe('race');
  }, 60_000);

  it('has a camera beside the road that always sees the car', () => {
    for (const id of ['copperyard', 'whitepine', 'varnmoor']) {
      const track = loadTrack(id);
      const { sim } = openSession(id);
      const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
      const space = new RoadSpace(track);
      for (let s = 100; s < Math.min(1500, track.length); s += 13) {
        sim.reset(1, { s, x: 0, speed: 0, traffic: 0 });
        space.follow(s);
        placeRoadside({ camera, space, track } as unknown as GameContext, { time: 0, dt: 0, alpha: 1, sim } as FrameInfo);
        camera.updateMatrixWorld();
        const seen = new Vector3(0, 0.6, space.toZ(s)).project(camera);
        expect(Math.hypot(seen.x, seen.y), `${id} ${s}`).toBeLessThan(0.02);
        expect(seen.z).toBeLessThan(1);
        expect(camera.position.distanceTo(new Vector3(0, 0.6, space.toZ(s)))).toBeGreaterThan(2);
      }
    }
  });
});
