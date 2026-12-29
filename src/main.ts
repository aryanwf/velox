// First: the models and pictures below are read while these modules load.
import './core/downloadedFiles';
import { PerspectiveCamera, Scene } from 'three';
import { lines } from 'virtual:game-files';
import { createAutoQuality, isNewPlayer } from './core/autoQuality';
import { keepLines } from './core/bakedLines';
import { SIM_DT } from './core/config';
import { captureErrors, type DebugState } from './core/debug';
import { fileUrl } from './core/download';
import { EventBus } from './core/events';
import { readIntent } from './core/invite';
import { depart } from './core/journey';
import { LightRegistry } from './core/lights';
import { FixedClock } from './core/loop';
import { MAP_OFFERS } from './core/maps';
import { wentOn } from './core/noGpu';
import { parseParams } from './core/params';
import { lightenForVisit, loadPreferences, savePreferences } from './core/preferences';
import { loading } from './core/progress';
import { Rng } from './core/rng';
import { parseSettings, usePreferences } from './core/settings';
import { SlowDriveWatch, type DrivePhase } from './core/slowDrive';
import { RoadSpace } from './core/space';
import { StageMaterials, toStage } from './core/stages';
import { loadTrack, TRACKS } from './core/tracks';
import type { MapId } from './core/track';
import { parseTrials } from './core/trials';
import { touchOnly, webglRenderer } from './core/support';
import { lerpState, type FrameInfo, type GameContext, type WorldModule } from './core/types';
import { WetnessField } from './core/wetness';
import { createGame } from './game';
import { createOnline, storedRoom } from './net/online';
import { createRender, QUALITY_PRESETS } from './render';
import { createUi } from './ui';
import { chipKind, chipName } from './ui/chipKind';
import { layOut } from './ui/trackMap';
import { createVehicles } from './vehicles';

const errors = captureErrors();
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const uiRoot = document.querySelector<HTMLElement>('#ui')!;

// boot.ts has set the player's saved game aside by then.
const benchmark = new URLSearchParams(location.search).has('benchmark') ? (await import('./benchmark/run')).benchmark : null;
const preferences = loadPreferences();
// A new player gets the quality picked for them. Asked before anything is kept in this browser; scripts and the benchmark
// stay as they are.
if (!benchmark && !navigator.webdriver && isNewPlayer()) {
  preferences.qualityAuto = true;
  savePreferences(preferences);
}
let renderer = '';
const autoQuality = createAutoQuality(() => {
  renderer ||= webglRenderer('webgl2') ?? '';
  return {
    chip: chipKind(renderer),
    name: chipName(renderer),
    memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    cores: navigator.hardwareConcurrency,
    width: screen.width,
    height: screen.height,
    touch: touchOnly((query) => matchMedia(query).matches),
  };
});
if (preferences.qualityAuto && !benchmark) preferences.quality = autoQuality.level();
// The benchmark stays the same on every machine.
if (wentOn && !benchmark) lightenForVisit(preferences);
const asked = parseParams(location.search);
// The address wins over the saved choice, for screenshots and checks.
const chosen = new URLSearchParams(location.search).has('quality') ? asked : { ...asked, quality: preferences.quality };
/** Where the seat of a race room is kept across a reload. */
const seats = (() => {
  try {
    return benchmark ? null : sessionStorage;
  } catch {
    return null;
  }
})();
// Everybody in a room drives on the same puddles, so the room's seed counts, not the address.
const seat = storedRoom(seats);
const params = benchmark ? { ...chosen, autodrive: true } : seat ? { ...chosen, seed: seat.world.seed } : chosen;
const rng = new Rng(params.seed);
const wetness = new WetnessField(rng.fork('wetness'));
const render = createRender(canvas, params, wetness);
renderer ||= render.gpu;
render.setTrials(parseTrials(location.search));
// A weaker computer on Automatic draws at 75 % and sharpens. Not for scripts, the benchmark or a quality from the address.
const sharp = !benchmark && !navigator.webdriver && !new URLSearchParams(location.search).has('quality') && autoQuality.sharp();
const startedAuto = preferences.qualityAuto;
// Choosing Automatic caps at once. A level picked there applies after a reload: until then the cap stays, unless it is the
// level in use.
render.capResolution(() => sharp && (preferences.qualityAuto || (startedAuto && preferences.quality !== params.quality)));
const quality = QUALITY_PRESETS[params.quality];

const track = loadTrack(params.track);
// Before the road and the game ask for them. Without the file they are found on the spot.
const lineFile = lines[track.id];
if (lineFile) keepLines(track, await (await fetch(fileUrl(lineFile))).arrayBuffer());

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
  snow: () => import('./world/snow'),
  highway: () => import('./world/highway'),
};
// The address of this file changes with every build.
const first = params.t === null && loading.isFirst(import.meta.url, `${track.map} ${params.quality}`);
const { createWorld } = await (MAPS[track.map] ?? MAPS.city!)();
await loading.step('building the road', 0.15);
const world = createWorld(ctx);
render.setEnvironment(world.environment ?? null);
if (world.drawDistance !== undefined) ctx.camera.far = world.drawDistance + 200;
await loading.step('fuelling the car', 0.22, 0.38);
const breathe = () => loading.breathe();
const vehicles = await createVehicles(ctx, breathe);
vehicles.setParked(world.parked);
if (world.oncoming) vehicles.setOncoming(world.oncoming);
render.setParked(world.parked);
render.setPlayerModel(() => vehicles.config.model);
render.setPlayerLamps(() => vehicles.config);
await breathe();
const game = createGame(ctx);
await breathe();
const clock = new FixedClock((dt) => game.step(dt, vehicles.garage.active));
const intent = readIntent();
// Connects to nothing until a room is made or joined, or the page before this one was in one.
const online = createOnline(game.online, {
  world: { track: track.id, weather: ctx.settings.weather, time: ctx.settings.timeOfDay, seed: params.seed },
  invited: intent && 'join' in intent ? intent.join : null,
  address: location.pathname + location.search,
  storage: seats,
  travel({ track: id, weather, time }) {
    const to = TRACKS[id]!;
    const shape = game.ui.view.tracks!.find((t) => t.id === id)!.shape;
    depart({
      setup: { eventId: null, modeId: 'online', trackId: id, difficultyId: null, condition: weather, time },
      map: MAP_OFFERS.find((m) => m.id === to.map)!.name,
      route: to.name,
      path: layOut(shape, 2).path,
    });
  },
  home: (address) => location.replace(address),
  show: (car) => vehicles.applyConfig(car ?? game.ui.view.garage.config),
});
// The others' cars are unpacked as the room names them: a hidden tab draws no frame that would ask for them.
online.subscribe(() => void vehicles.ready(game.sim.rivals));

await breathe();
const ui = createUi(ctx, uiRoot, game.ui, vehicles, preferences, render.gpu, online, autoQuality, render.shown);
const slowDrive = new SlowDriveWatch(() => autoQuality.lower(params.quality));
for (const run of ['game:started', 'game:reset'] as const) ctx.bus.on(run, () => slowDrive.restart());

/** Only a level that the game picked is judged, and only while the game runs at it. */
const judged = () => !benchmark && !wentOn && preferences.qualityAuto && preferences.quality === params.quality && params.quality !== 'low';

function drivePhase(): DrivePhase {
  const { view } = game.ui;
  if (vehicles.garage.active || view.photo || view.replay) return 'other';
  if (view.results || game.sim.mode === 'paused') return 'menu';
  return game.sim.mode === 'playing' && !view.session?.grid ? 'driving' : 'other';
}

let frozen = params.t !== null;
let dirty = true;
let ready = false;
let lastFrameTime = 0;
let lastReal = performance.now();
let fps = 0;

/** `at` is when the picture is for, on the clock of performance.now(). Without `picture` the canvas keeps the last one. */
function drawFrame(at = performance.now(), picture = true): void {
  // First: it places the cars of the other players where this picture shows them.
  online.frame(at, clock.alpha);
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
  if (picture) render.render(frame);
  dirty = false;
}

/** Back to the first moment, as when the page had just loaded. */
function restart(): void {
  clock.reset();
  lastFrameTime = 0;
  game.reset(params.seed);
}

function stepTo(t: number): DebugState {
  frozen = true;
  if (t < clock.time) restart();
  clock.stepTo(t);
  drawFrame();
  // A frozen page is drawn again only when something asks: a car that was still to come does.
  if (vehicles.loading) void vehicles.ready().then(() => (dirty = true));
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

function resize(): void {
  // It clears the canvas, so the next picture has to be drawn.
  slowDrive.interrupt();
  if (benchmark) render.resize(...benchmark.size);
  else render.resize(window.innerWidth, window.innerHeight);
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
  // A race waits for its cars: nothing counts down or drives off without them. A room's clock does not wait.
  clock.advance(vehicles.loading && game.ui.view.session && online.view.code === null ? 0 : elapsed);
  const picture = !judged() || !slowDrive.frame(elapsed * 1000, drivePhase());
  drawFrame(now, picture);
  if (picture) ui.drawn(now);
}

window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => online.hidden(document.hidden));
// A page loaded in a tab that is already in the background gets no such event.
online.hidden(document.hidden);
window.addEventListener('pagehide', () => online.unload());
canvas.addEventListener('webglcontextlost', () => console.error('WebGL context lost'));
ctx.bus.on('stage:changed', () => (dirty = true));

// For screenshots and checks; the finished game has no such door.
if (import.meta.env.DEV) window.__game = {
  online,
  get state() {
    return state();
  },
  stepTo,
  drive(on) {
    (params as { autodrive: boolean }).autodrive = on;
  },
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
    const gl = canvas.getContext('webgl2')!;
    const pixel = new Uint8Array(4);
    const times: number[] = [];
    for (let i = 0; i < frames; i++) {
      const start = performance.now();
      clock.stepTo(clock.time + 1 / 60);
      drawFrame();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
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

// The car of the garage, which the menus have just asked for.
await vehicles.ready();
// The benchmark drives its race without a wait, so it needs every car from the start.
if (benchmark) await vehicles.unpackRest(async () => {});
await vehicles.prepare(breathe);
resize();
await loading.step('setting up the shaders', 0.38);
if (params.t !== null) stepTo(params.t);
else {
  // Without this the very first picture would wait for the driver, and the page would stand still for as long.
  if (first) await loading.shaders(render.prepareShaders());
  await loading.step('first picture', 0.9);
  drawFrame();
  // A race chosen on the page before this one starts with that picture, and its cars belong to the start.
  if (await vehicles.ready(game.sim.rivals)) drawFrame();
  loading.finished();
}
await loading.step('Ready', 1);
lastReal = performance.now();
ready = true;
/** The other cars are unpacked while no run or replay is on the screen. */
const spare = () => new Promise<void>((resolve) => {
  const check = () => (game.ui.view.session || game.ui.view.replay || online.view.code !== null ? setTimeout(check, 500) : resolve());
  setTimeout(check, 300);
});
if (!frozen && !benchmark) void vehicles.unpackRest(spare);
if (benchmark) benchmark.run({ canvas, clock, drawFrame, restart, preferences, settings: ctx.settings, game, render, uniforms: ctx.uniforms });
else requestAnimationFrame(loop);
