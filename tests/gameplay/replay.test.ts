import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { neutral } from '../../src/game/controls';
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
      if (i === 11) sim.player.hits![1] = 0.8;
    }
    actions.replay!(true);
    expect(view.replay).toBeNull();
    actions.finish();
    expect(view.results!.replay).toBe(true);
    drive(1);
    const present = JSON.stringify([cars(), sim.time, sim.player.wheels, sim.player.hits, sim.player.rpm]);
    actions.replay!(true);
    // Dents appear when they happened, not from the start.
    expect(sim.player.hits![1]).toBe(0);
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
    expect(sim.player.hits![1]).toBeCloseTo(0.8);
    actions.replay!(false);
    expect(view.replay).toBeNull();
    expect(JSON.stringify([cars(), sim.time, sim.player.wheels, sim.player.hits, sim.player.rpm])).toBe(present);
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
    sim.player.hits![1] = 0.8;
    session.actions.restart();
    expect(sim.player.hits).toEqual([0, 0, 0, 0, 0, 0]);
    expect(session.view.replay).toBeNull();
    expect(session.view.session?.modeId).toBe('race');
  }, 60_000);

  it('brings back sliding wheels, brakes and contacts, for the marks, the smoke, the sparks and the noise', () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ version: 5, reputation: 5000 }), setItem: () => {} });
    const opened = openSession('boulevard');
    const { sim, session, bus } = opened;
    enter(opened, 'boulevard-sprint');
    session.actions.launch!();
    const wheels = () => sim.player.wheels.map((w) => [w.slip, w.load, w.spin]).flat();
    const seen: { wheels: number[]; brake: number }[] = [];
    const heard: number[] = [];
    bus.on('game:contact', () => heard.push(1));
    // Into the wall with locked wheels.
    for (let i = 0; i < 12 / SIM_DT; i++) {
      if (i % 60 === 0) seen.push({ wheels: wheels(), brake: sim.player.brake });
      const braking = i > 7.5 / SIM_DT;
      sim.step(SIM_DT, { ...neutral(), throttle: braking ? 0 : 1, brake: braking ? 1 : 0, handbrake: braking, steer: i > 6 / SIM_DT ? 0.6 : 0 }, false);
      session.step(SIM_DT);
    }
    const live = heard.length;
    expect(live).toBeGreaterThan(0);
    expect(Math.max(...seen.map((s) => s.wheels[6]!))).toBeGreaterThan(0.4);
    session.actions.finish();
    heard.length = 0;
    session.actions.replay!(true);
    for (let i = 1; i < 23; i++) {
      for (let n = 0; n < 60; n++) session.replaying(SIM_DT);
      expect(Math.abs(sim.player.brake - seen[i]!.brake)).toBeLessThan(0.35);
      if (i > 19) wheels().forEach((v, k) => k % 3 === 0 && expect(Math.abs(v - seen[i]!.wheels[k]!), `slip at ${i / 2} s`).toBeLessThan(0.35));
    }
    expect(heard.length).toBeGreaterThan(live * 0.8);
    // Showing it does not record it again.
    session.actions.replay!(false);
    heard.length = 0;
    session.actions.replay!(true);
    for (let n = 0; n < 11.4 / SIM_DT; n++) session.replaying(SIM_DT);
    expect(heard.length).toBeLessThanOrEqual(live);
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
