import { PerspectiveCamera, Scene } from 'three';
import { SIM_DT } from './core/config';
import { captureErrors, type DebugState } from './core/debug';
import { EventBus } from './core/events';
import { LightRegistry } from './core/lights';
import { FixedClock } from './core/loop';
import { parseParams } from './core/params';
import { loadPreferences } from './core/preferences';
import { loading } from './core/progress';
import { Rng } from './core/rng';
import { parseSettings, usePreferences } from './core/settings';
import { RoadSpace } from './core/space';
import { StageMaterials, toStage } from './core/stages';
import { loadTrack } from './core/tracks';
import type { MapId } from './core/track';
import { lerpState, type FrameInfo, type GameContext, type WorldModule } from './core/types';
import { WetnessField } from './core/wetness';
import { createGame } from './game';
import { createRender, QUALITY_PRESETS } from './render';
import { createUi } from './ui';
import { createVehicles } from './vehicles';

const errors = captureErrors();
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const uiRoot = document.querySelector<HTMLElement>('#ui')!;

const preferences = loadPreferences();
const asked = parseParams(location.search);
// The address wins over the saved choice, for screenshots and checks.
const params = new URLSearchParams(location.search).has('quality') ? asked : { ...asked, quality: preferences.quality };
const rng = new Rng(params.seed);
const wetness = new WetnessField(rng.fork('wetness'));
const render = createRender(canvas, params, wetness);
const quality = QUALITY_PRESETS[params.quality];

const track = loadTrack(params.track);

const ctx: GameContext = {
  scene: new Scene(),
  camera: new PerspectiveCamera(60, 1, 0.3, quality.drawDistance + 200),
  params,
  quality,
  settings: usePreferences(parseSettings(location.search), preferences, location.search),
  preferences,
  rng,
  bus: new EventBus(),
  space: new RoadSpace(track),
  track,
  lights: new LightRegistry(),
  stageMaterials: new StageMaterials(),
  wetness,
  uniforms: render.uniforms,
  surfaces: render.surfaces,
  stage: render.stage,
};

render.attach(ctx);
// Each map is loaded only when a track needs it. Add yours here; until then its tracks run through the city.
const MAPS: Partial<Record<MapId, () => Promise<{ createWorld(ctx: GameContext): WorldModule }>>> = {
  city: () => import('./world'),
  highway: () => import('./world/highway'),
};
await loading.step(track.map === 'city' ? 'Building the city' : 'Building the road', 0.58);
const { createWorld } = await (MAPS[track.map] ?? MAPS.city!)();
const world = createWorld(ctx);
render.setEnvironment(world.environment ?? null);
if (world.drawDistance !== undefined) ctx.camera.far = world.drawDistance + 200;
await loading.step('Fuelling the car', 0.68);
const vehicles = createVehicles(ctx);
vehicles.setParked(world.parked);
const game = createGame(ctx);
const ui = createUi(ctx, uiRoot, game.ui, vehicles, preferences);
const clock = new FixedClock((dt) => game.step(dt, vehicles.garage.active));

let frozen = params.t !== null;
let dirty = true;
let ready = false;
let lastFrameTime = 0;
let lastReal = performance.now();
let fps = 0;

function drawFrame(): void {
  const dz = ctx.space.recentre(game.sim.player.s);
  if (dz !== 0) ctx.bus.emit('origin:shift', { dz });
  ctx.space.follow(lerpState(game.sim.player, clock.alpha).s);
  const time = clock.time + clock.alpha * SIM_DT;
  const frame: FrameInfo = { time, dt: Math.max(0, time - lastFrameTime), alpha: clock.alpha, sim: game.sim };
  lastFrameTime = time;
  world.update(frame);
  vehicles.update(frame);
  game.update(frame);
  vehicles.garage.aim(ctx.camera);
  ui.update(frame);
  render.render(frame);
  dirty = false;
}

/** Waits until the GPU has drawn everything it was given. Reading a pixel is the only way that browsers do not skip. */
function finishFrame(): void {
  const gl = canvas.getContext('webgl2')!;
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, PIXEL);
}
const PIXEL = new Uint8Array(4);

function stepTo(t: number): DebugState {
  frozen = true;
  if (t < clock.time) {
    clock.reset();
    lastFrameTime = 0;
    game.reset(params.seed);
  }
  clock.stepTo(t);
  drawFrame();
  return state();
}

function state(): DebugState {
  const { sim } = game;
  return {
    ready,
    frozen,
    time: clock.time,
    mode: sim.mode,
    stage: render.stage.current,
    wiping: render.stage.wiping,
    speedKmh: sim.player.speed * 3.6,
    position: { s: sim.player.s, x: sim.player.x },
    traffic: sim.traffic.map(({ id, s, x, type }) => ({ id, s, x, type })),
    score: sim.score,
    crashes: sim.crashes,
    fps,
    ...render.stats,
    gpu: render.gpu,
    errors: [...errors],
  };
}

/**
 * Draws behind the loading screen until frames come regularly. The browser and the driver go on preparing shaders and
 * textures for a while after the first frame, and stop the picture for up to half a second when they do.
 */
async function settle(): Promise<void> {
  const begin = performance.now();
  let last = begin;
  for (let steady = 0; steady < SETTLED && last - begin < SETTLE_LIMIT; ) {
    drawFrame();
    // A page in the background gets no animation frames, but should go on loading.
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
      setTimeout(resolve, 1000);
    });
    const now = performance.now();
    steady = now - last < 50 ? steady + 1 : 0;
    last = now;
  }
}
/** Frames in a row without a pause, and the longest wait for them in ms. */
const SETTLED = 60;
const SETTLE_LIMIT = 5000;

function resize(): void {
  render.resize(window.innerWidth, window.innerHeight);
  dirty = true;
}

function loop(now: number): void {
  requestAnimationFrame(loop);
  const elapsed = (now - lastReal) / 1000;
  lastReal = now;
  if (frozen) {
    if (dirty) drawFrame();
    return;
  }
  if (elapsed > 0) fps += (1 / elapsed - fps) * (fps === 0 ? 1 : 0.05);
  clock.advance(elapsed);
  drawFrame();
}

window.addEventListener('resize', resize);
canvas.addEventListener('webglcontextlost', () => console.error('WebGL context lost'));
ctx.bus.on('stage:changed', () => (dirty = true));

window.__game = {
  get state() {
    return state();
  },
  stepTo,
  resume() {
    frozen = false;
    lastReal = performance.now();
  },
  setStage(stage, wipe = false) {
    if (!import.meta.env.DEV) return;
    render.stage.request(toStage(stage), wipe);
    if (frozen) drawFrame();
  },
  bench(frames = 120) {
    const times: number[] = [];
    for (let i = 0; i < frames; i++) {
      const start = performance.now();
      clock.stepTo(clock.time + 1 / 60);
      drawFrame();
      finishFrame();
      times.push(performance.now() - start);
    }
    const sorted = [...times].sort((a, b) => a - b);
    return {
      frames,
      msMean: times.reduce((a, b) => a + b, 0) / frames,
      msP95: sorted[Math.floor(frames * 0.95)] ?? 0,
    };
  },
};

resize();
await loading.step('Compiling shaders', 0.76);
if (params.t !== null) stepTo(params.t);
else await settle();
await loading.step('Ready', 1);
lastReal = performance.now();
ready = true;
requestAnimationFrame(loop);
