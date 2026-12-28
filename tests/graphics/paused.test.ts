import { PerspectiveCamera, Scene, Texture, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { LightRegistry } from '../../src/core/lights';
import { Rng } from '../../src/core/rng';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext, PlayerState } from '../../src/core/types';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import { neutral } from '../../src/game/controls';
import { createPlayerState } from '../../src/game/racer';
import { Recording, Replay } from '../../src/game/replay';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import type { Particles } from '../../src/render/particles';
import { noiseTime } from '../../src/render/motionBlur';
import { Pipeline } from '../../src/render/pipeline';
import { StandIns } from '../../src/render/standIns';
import type { RoadUniforms } from '../../src/render/surfaces';
import { TyreTracks } from '../../src/render/tyreTracks';
import { VehicleBoxes } from '../../src/render/vehicleBoxes';

const player = Object.assign(createPlayerState() as PlayerState, { s: 200, prevS: 200, speed: 50 });
/** A frame of a game that was paused at 6 s; `time` keeps running. */
const paused = (time: number): FrameInfo =>
  ({ time, dt: 1 / 60, alpha: (time * 60) % 1, sim: { mode: 'paused', time: 6, player, traffic: [], rivals: [], feel: { speed: 0.8, boost: 0, accel: 0 } } }) as unknown as FrameInfo;

/** A drive over wet road, watched again: the game is in its menu, not paused. */
function replayed() {
  const sim = new Simulation(1, new EventBus(), new TrackSurface(loadTrack('boulevard'), () => 0));
  sim.reset(1, { s: 200, speed: 50, traffic: 0 });
  sim.mode = 'playing';
  const recording = new Recording(sim);
  recording.clear();
  for (let i = 0; i < 600; i++) {
    sim.step(SIM_DT, neutral(), true);
    recording.record();
  }
  sim.mode = 'menu';
  const replay = new Replay(sim, recording);
  replay.start();
  replay.step(2);
  return { sim, replay };
}

/** Numbers of every full-screen pass of one frame, as they are when it is drawn. */
function passesOf(pipeline: Pipeline, drawn: string[], uTime: { value: number }, frame: FrameInfo): string[] {
  drawn.length = 0;
  uTime.value = frame.time;
  pipeline.render(6, { x: 0, width: 640 }, -1, frame, 1);
  return [...drawn];
}

/** A pipeline that writes down, instead of drawing, the numbers that each pass is given. */
function recorded() {
  const drawn: string[] = [];
  const uTime = { value: 0 };
  const renderer = new Proxy(
    {
      getPixelRatio: () => 1,
      render(object: { material?: { uniforms?: Record<string, { value: unknown }> } }) {
        const uniforms = object.material?.uniforms;
        if (!uniforms) return;
        // The haze drifts with the weather, which goes on.
        const shown = Object.entries(uniforms).filter(([name]) => !(name === 'uTime' && 'uHaze' in uniforms));
        drawn.push(JSON.stringify(shown.map(([name, { value }]) => [name, value instanceof Texture ? value.id : value])));
      },
    },
    { get: (target, name) => (name in target ? target[name as keyof typeof target] : () => {}), set: () => true },
  ) as unknown as WebGLRenderer;

  const camera = new PerspectiveCamera(60, 16 / 9, 0.3, 500);
  camera.updateMatrixWorld();
  const value = <T>(v: T) => ({ value: v });
  const ctx = {
    scene: new Scene(),
    camera,
    quality: { name: 'high', msaa: 4, reflectionScale: 0.5, maxVolumetricLights: 8 },
    settings: { motionBlur: 1, look: 'natural', lensDrops: true },
    rng: new Rng(1),
    lights: new LightRegistry(),
    space: new RoadSpace(loadTrack('boulevard')),
    uniforms: {
      uTime,
      uBend: value(0), uBendZ: value(0), uPath: value(null), uPathZ: value(0), uWetness: value(0), uRain: value(0),
      uIndoors: value(0), uPuddleMap: value(null), uReflectionMap: value(null), uReflectionMatrix: value(camera.matrixWorld.clone()), uReflectionStrength: value(1),
    },
  } as unknown as GameContext;
  const road = { uMirrorLevel: value(0), uReflectionDepth: value(null), uReflectionInverse: value(camera.matrixWorld.clone()) } as unknown as RoadUniforms;
  const pipeline = new Pipeline(renderer, ctx, road, new VehicleBoxes(), { draw: () => {} } as unknown as Particles, new StandIns(ctx.scene));
  const size = { width: 640, height: 360 };
  pipeline.resize(size, [size], 640, 360, false);
  return { pipeline, drawn, uTime };
}

describe('a paused game', () => {
  it('gives every pass the same numbers from one frame to the next', () => {
    const { pipeline, drawn, uTime } = recorded();

    const first = passesOf(pipeline, drawn, uTime, paused(6.5));
    expect(first.some((pass) => pass.includes('tVelocity'))).toBe(true);
    expect(passesOf(pipeline, drawn, uTime, paused(6.517))).toEqual(first);
  });

  it('leaves the tyre tracks on a wet road as they are', () => {
    const uTyreTracks = { value: null as { image: { data: Uint8Array } } | null };
    const tracks = new TyreTracks({ uniforms: { uTyreTracks } } as unknown as GameContext, (_s, _x, out) => Object.assign(out, { snow: 0, water: 1, rubber: 0 }), () => {});
    const car = createPlayerState() as PlayerState;
    car.wheels.forEach((wheel) => Object.assign(wheel, { load: 1 }));
    const update = (mode: string, s: number) => {
      Object.assign(car, { s, prevS: s });
      tracks.update({ alpha: 1, dt: 1 / 60, sim: { mode, player: car, traffic: [], rivals: [] } } as unknown as FrameInfo, PLAYER_SPECS.h7);
    };
    for (let i = 0; i <= 50; i++) update('playing', 100 + i * 0.4);
    const before = uTyreTracks.value!.image.data.slice();
    for (let i = 0; i < 32; i++) update('paused', 100 + 50 * 0.4);
    expect(uTyreTracks.value!.image.data).toEqual(before);
  });

  it('holds the noise in a replay that the player has stopped, and only then', () => {
    const { pipeline, drawn, uTime } = recorded();
    const { sim, replay } = replayed();
    const frame = (time: number) => ({ time, dt: 1 / 60, alpha: (time * 60) % 1, sim }) as unknown as FrameInfo;
    const playing = passesOf(pipeline, drawn, uTime, frame(20));
    expect(passesOf(pipeline, drawn, uTime, frame(20.017))).not.toEqual(playing);
    replay.paused = true;
    replay.step(SIM_DT);
    const first = passesOf(pipeline, drawn, uTime, frame(20.5));
    expect(first.some((pass) => pass.includes('tVelocity'))).toBe(true);
    expect(passesOf(pipeline, drawn, uTime, frame(20.517))).toEqual(first);
    replay.stop();
    expect(noiseTime(frame(21))).toBe(21);
  });

  it('leaves the tyre tracks of a stopped replay as they are', () => {
    const uTyreTracks = { value: null as { image: { data: Uint8Array } } | null };
    const tracks = new TyreTracks({ uniforms: { uTyreTracks } } as unknown as GameContext, (_s, _x, out) => Object.assign(out, { snow: 0, water: 1, rubber: 0 }), () => {});
    const { sim, replay } = replayed();
    const data = () => uTyreTracks.value!.image.data;
    const update = () => {
      replay.step(1 / 60);
      tracks.update({ alpha: 1, dt: 1 / 60, sim } as unknown as FrameInfo, PLAYER_SPECS.h7);
    };
    for (let i = 0; i < 60; i++) update();
    replay.paused = true;
    update();
    const before = data().slice();
    expect(before.some((v) => v > 0)).toBe(true);
    for (let i = 0; i < 32; i++) update();
    expect(data()).toEqual(before);
    replay.paused = false;
    replay.speed = 0.001;
    for (let i = 0; i < 32; i++) update();
    expect(data()).not.toEqual(before);
  });
});
