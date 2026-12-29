/** Drives the scene of this page by computer, measures it, and goes on to the next or shows the result. */
import type { FixedClock } from '../core/loop';
import type { Preferences } from '../core/preferences';
import type { GraphicsSettings } from '../core/settings';
import type { GameModule, RenderModule, SharedUniforms } from '../core/types';
import { CardTimer, type TimerExtension } from './cardTimer';
import { compareRun } from './compareRun';
import { DIFFICULTY, keepCarry, sceneAddress, SCENES, startAddress, type Carry } from './plan';
import { browserName, type Drive, type Machine, type Measured, type SceneResult } from './report';
import { failedBox, padPresses, resultScreen, runningBox } from './screen';
import { leave, page, VERSION, type BenchmarkPage } from './setup';
import { averageFps, fasterThanRefresh, lowFps, mean, percentile, spread } from './stats';
import { keepAwake } from './wakeLock';

export interface BenchmarkHost {
  readonly canvas: HTMLCanvasElement;
  readonly clock: FixedClock;
  drawFrame(): void;
  /** Puts clock and game back to the first moment. */
  restart(): void;
  /** The game's own, which the benchmark has set aside: changed for this page only and never saved. */
  readonly preferences: Preferences;
  readonly settings: GraphicsSettings;
  readonly game: GameModule;
  readonly render: RenderModule;
  readonly uniforms: SharedUniforms;
}

export interface Benchmark {
  /** For render.resize: the drawing resolution, whatever the window is. */
  readonly size: readonly [width: number, height: number, pixelRatio: number];
  /** Takes the place of the game's own loop. */
  run(host: BenchmarkHost): void;
}

/** Frames on which nothing is drawn, to find the refresh rate of the screen; the first few still carry work from loading. */
const IDLE_SKIP = 10;
const IDLE_FRAMES = 60;
/** Milliseconds from the start of a race after which a scene is given up. */
const LIMIT = 120_000;
/** Frames to wait for the last times of the graphics card. */
const SETTLE_FRAMES = 120;
/** Simulated time counts whole steps, so this only forgives the rounding of their sum. */
const EXACT = 1e-6;
const START_BUTTON = 9;
const BACK_BUTTON = 1;

function run({ options, carry }: BenchmarkPage, host: BenchmarkHost): void {
  const { canvas, clock, game, render, uniforms } = host;
  const index = carry.results.length;
  const scene = SCENES[index]!;
  const gl = canvas.getContext('webgl2')!;
  const extension = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  // The fixed drawing resolution keeps its shape in any window.
  canvas.style.objectFit = 'contain';

  let phase: 'idle' | 'drive' | 'settle' | 'over' = 'idle';
  let timer: CardTimer | null = null;
  let timed = false;
  /** The drive from behind the car, once it is done and the one from the driver's seat is under way. */
  let behind: Drive | null = null;
  let outran = false;
  let spoiled = false;
  let problem: string | null = null;
  let last: number | null = null;
  let measuredLast = false;
  let raceStart = 0;
  let measureStart: number | null = null;
  let wallStart = 0;
  let waited = 0;
  let shown = 0;
  const idle: number[] = [];
  let refresh: number | null = carry.machine?.refresh ?? null;
  const intervals: number[] = [];
  const cpu: number[] = [];
  const calls: number[] = [];
  const triangles: number[] = [];

  const address = (next: Carry) => sceneAddress(location.pathname, options, SCENES[next.results.length]!);

  const stop = () => {
    phase = 'over';
    leave();
  };
  const box = runningBox(stop);
  let title = `${scene.name}, scene ${index + 1} of ${SCENES.length}`;
  const why = carry.restarted ? ' again, the tab was hidden' : carry.startedOver ? ', started over: the earlier results were too old' : '';
  box.show(`${title}: getting ready${why}`, 0);

  const presses = padPresses();
  // A hidden tab is drawn rarely or not at all, which spoils the numbers.
  const onVisibility = () => {
    if (document.hidden && (phase === 'drive' || phase === 'settle')) spoiled = true;
    else if (phase === 'idle') idle.length = 0;
  };
  document.addEventListener('visibilitychange', onVisibility);
  canvas.addEventListener('webglcontextlost', () => (problem = 'the browser took the graphics away from the game'));

  const start = () => {
    refresh ??= idle.length > 0 ? Math.round(1000 / percentile(Float64Array.from(idle).sort(), 0.5)) : null;
    const { actions, view } = game.ui;
    actions.enter?.({ eventId: scene.eventId, modeId: 'race', trackId: scene.trackId, difficultyId: DIFFICULTY, condition: scene.condition, time: scene.time });
    if (view.session?.grid?.event.id !== scene.eventId) problem = `the race ${scene.eventId} could not be started`;
    actions.launch?.();
    raceStart = clock.time;
    wallStart = performance.now();
    if (extension) timer = new CardTimer(gl, extension);
    // Once for the page: each drive has a timer of its own.
    if (timer && !timed) {
      timed = true;
      render.timePasses({ push: (name) => timer?.push(name), pop: () => timer?.pop() });
    }
    phase = 'drive';
  };

  const measured = (): Measured | null => {
    if (intervals.length === 0) return null;
    return {
      seconds: Math.min(options.seconds, clock.time - measureStart!),
      frames: intervals.length,
      fps: averageFps(intervals),
      low: lowFps(intervals),
      frame: spread(intervals),
      cpu: spread(cpu),
      card: timer?.result() ?? null,
      calls: mean(calls),
      triangles: mean(triangles),
    };
  };

  const machine = (): Machine => carry.machine ?? {
    version: VERSION,
    chip: render.gpu,
    browser: browserName(navigator.userAgent),
    refresh,
    window: [window.innerWidth, window.innerHeight],
    pixelRatio: window.devicePixelRatio,
    scene: [uniforms.uResolution.value.x, uniforms.uResolution.value.y],
  };

  /** The same race again from its start, seen from the driver's seat: the same stretch of road. */
  const sitDown = () => {
    host.preferences.cameraView = 'cockpit';
    title = `${scene.name} from the driver's seat, scene ${index + 1} of ${SCENES.length}`;
    intervals.length = cpu.length = calls.length = triangles.length = 0;
    measureStart = null;
    measuredLast = false;
    waited = 0;
    host.restart();
    start();
    requestAnimationFrame(tick);
  };

  const finish = () => {
    const found = measured();
    const covered = found?.seconds ?? 0;
    if (!problem && covered < options.seconds - EXACT) problem = `cut short after ${covered.toFixed(1)} of ${options.seconds} s`;
    timer?.dispose();
    timer = null;
    const made = machine();
    // A rate that the frames outrun is not the screen's, and says nothing about what holds them back.
    outran ||= fasterThanRefresh(intervals, made.refresh);
    const drive: Drive = { problem, measured: found };
    if (scene.seat && !behind && !problem) {
      behind = drive;
      return sitDown();
    }
    phase = 'over';
    const seat = behind ? drive : scene.seat ? { problem: 'not driven, because the drive before it did not end as it should', measured: null } : undefined;
    const result: SceneResult = { id: scene.id, restarted: carry.restarted, ...(behind ?? drive), ...(seat && { seat }) };
    const steady = outran ? { ...made, refresh: null } : made;
    const next: Carry = { results: [...carry.results, result], machine: steady, restarted: false, startedOver: carry.startedOver };
    let failed = '';
    if (next.results.length < SCENES.length) {
      if (keepCarry(() => sessionStorage, next, options, VERSION, Date.now())) {
        box.show(`Loading scene ${next.results.length + 1} of ${SCENES.length}`, 1);
        location.replace(address(next));
        return;
      }
      failed = 'This browser cannot carry results from one scene to the next, so the run ends here.';
    }
    // Stills the sound of the engine before the last picture.
    game.ui.actions.pause();
    host.drawFrame();
    box.remove();
    document.removeEventListener('visibilitychange', onVisibility);
    resultScreen(steady, options, next, failed, {
      again: () => location.replace(startAddress(location.pathname, options)),
      back: leave,
    });
  };

  const tick = (now: number) => {
    if (phase === 'over') return;
    if (presses().some((b) => b === START_BUTTON || b === BACK_BUTTON)) return stop();
    const elapsed = last === null ? 0 : now - last;
    last = now;
    if (document.hidden) return void requestAnimationFrame(tick);
    if (spoiled) {
      phase = 'over';
      // The same scene from the start; without a store it is the whole run.
      keepCarry(() => sessionStorage, { ...carry, restarted: true }, options, VERSION, Date.now());
      location.replace(address(carry));
      return;
    }

    if (measuredLast) intervals.push(elapsed);
    measuredLast = false;
    timer?.collect();

    if (phase === 'idle') {
      if (elapsed > 0) idle.push(elapsed);
      if (idle.length >= IDLE_SKIP + IDLE_FRAMES) {
        idle.splice(0, IDLE_SKIP);
        start();
      }
    } else if (phase === 'drive') {
      const driven = clock.time - raceStart;
      const late = performance.now() - wallStart > LIMIT;
      const done = measureStart !== null && clock.time - measureStart >= options.seconds - EXACT;
      // A frozen or different picture is not what is to be measured.
      if (!game.ui.view.results && (game.sim.mode !== 'playing' || !game.ui.view.session)) {
        problem ??= 'the race was paused or left during the run, so this is not a normal result';
      }
      if (problem || late || done || game.ui.view.results) phase = 'settle';
      else {
        const measuring = driven >= options.warmup;
        if (measuring) {
          measureStart ??= clock.time;
          timer?.begin();
        }
        const before = performance.now();
        clock.advance(elapsed / 1000);
        host.drawFrame();
        if (measuring) {
          cpu.push(performance.now() - before);
          timer?.end();
          calls.push(render.stats.drawCalls);
          triangles.push(render.stats.triangles);
          measuredLast = true;
        }
        if (now - shown > 500) {
          shown = now;
          box.show(`${title}: ${measuring ? 'measuring' : 'warming up'}`, Math.min(1, driven / (options.warmup + options.seconds)));
        }
      }
    } else if (!timer || timer.waiting === 0 || ++waited > SETTLE_FRAMES) return finish();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** The comparison takes minutes without input, so the screen is kept on. */
function comparison(of: BenchmarkPage, host: BenchmarkHost): void {
  const release = keepAwake();
  compareRun(of, host)
    .catch((error: unknown) => {
      console.error(error);
      failedBox(leave);
      // Stills the sound of the engine.
      host.game.ui.actions.pause();
      host.drawFrame();
    })
    .finally(release);
}

export const benchmark: Benchmark | null = page && { size: [page.options.width, page.options.height, 1], run: (host) => (page!.options.compare ? comparison(page!, host) : run(page!, host)) };
