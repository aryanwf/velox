/**
 * Drives the scene of this page over and over, once or twice for every variant and switching between them in place, then
 * takes a picture of each, and goes on to the next scene or shows the result.
 */
import { SIM_DT } from '../core/config';
import { CardTimer, type TimerExtension } from './cardTimer';
import { BLOCKS, compare, trimmedMean, VARIANTS, type Block, type Variant } from './comparison';
import { keepPicture, readPicture } from './pictures';
import { DIFFICULTY, keepCarry, sceneAddress, SCENES, startAddress, type Carry } from './plan';
import { browserName, type Machine, type SceneResult } from './report';
import type { BenchmarkHost } from './run';
import { padPresses, resultScreen, runningBox } from './screen';
import { leave, VERSION, type BenchmarkPage } from './setup';
import { fasterThanRefresh, percentile } from './stats';
import type { PictureSet } from './viewer';

const IDLE_SKIP = 10;
const IDLE_FRAMES = 60;
/** Milliseconds after which a block is given up. */
const LIMIT = 120_000;
/** Frames to wait for the last times of the graphics card. */
const SETTLE_FRAMES = 120;
const EXACT = 1e-6;
const START_BUTTON = 9;
const BACK_BUTTON = 1;
/** Simulated seconds of the warm-up of each variant. */
const WARM = 0.25;
/** Seconds from the start of a block to the moment in the pictures. */
const PICTURE_AT = 2;
/** Seconds that a page takes besides its blocks, for the time left: loading, warming up and pictures. */
const PAGE_SECONDS = 25;

export async function compareRun({ options, carry }: BenchmarkPage, host: BenchmarkHost): Promise<void> {
  const { canvas, clock, game, render, uniforms, settings } = host;
  const index = carry.results.length;
  const scene = SCENES[index]!;
  const gl = canvas.getContext('webgl2')!;
  const extension = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  canvas.style.objectFit = 'contain';

  let phase: 'idle' | 'drive' | 'over' = 'idle';
  let spoiled = false;
  let problem: string | null = null;
  const address = (next: Carry) => sceneAddress(location.pathname, options, SCENES[next.results.length]!);
  const box = runningBox(() => {
    phase = 'over';
    leave();
  }, 'Keep the window in front and the screen on.');
  const why = carry.restarted ? ' again, the tab was hidden' : carry.startedOver ? ', started over: the earlier results were too old' : '';
  box.show(`${scene.name}, scene ${index + 1} of ${SCENES.length}: getting ready${why}`, index / SCENES.length);

  const presses = padPresses();
  const idle: number[] = [];
  const onVisibility = () => {
    if (document.hidden && phase === 'drive') spoiled = true;
    else if (phase === 'idle') idle.length = 0;
  };
  document.addEventListener('visibilitychange', onVisibility);
  canvas.addEventListener('webglcontextlost', () => (problem = 'the browser took the graphics away from the game'));

  /** Never settles once the run is left or started over. */
  const nextFrame = async (): Promise<number> => {
    for (;;) {
      const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
      if (phase !== 'over' && presses().some((b) => b === START_BUTTON || b === BACK_BUTTON)) {
        phase = 'over';
        leave();
      }
      if (phase === 'over') return new Promise<number>(() => {});
      if (document.hidden) continue;
      if (!spoiled) return now;
      phase = 'over';
      keepCarry(() => sessionStorage, { ...carry, restarted: true }, options, VERSION, Date.now());
      location.replace(address(carry));
    }
  };

  let last: number | null = null;
  while (idle.length < IDLE_SKIP + IDLE_FRAMES) {
    const now = await nextFrame();
    if (last !== null) idle.push(now - last);
    last = now;
  }
  idle.splice(0, IDLE_SKIP);
  const refresh = carry.machine ? carry.machine.refresh : Math.round(1000 / percentile(Float64Array.from(idle).sort(), 0.5));
  // As the game is, before anything is switched.
  const machine: Machine = carry.machine ?? {
    version: VERSION,
    chip: render.gpu,
    browser: browserName(navigator.userAgent),
    refresh,
    window: [window.innerWidth, window.innerHeight],
    pixelRatio: window.devicePixelRatio,
    scene: [uniforms.uResolution.value.x, uniforms.uResolution.value.y],
  };
  phase = 'drive';

  let timer: CardTimer | null = null;
  // Once: the times of every block go to a timer of its own.
  if (extension) render.timePasses({ push: (name) => timer?.push(name), pop: () => timer?.pop() });

  /** The same race from its start, with `variant` on, simulated without pictures up to the second `at` and drawn once. */
  const restart = (variant: Variant, at: number) => {
    render.setTrials(new Set(variant.trials));
    host.restart();
    const { actions, view } = game.ui;
    actions.enter?.({ eventId: scene.eventId, modeId: 'race', trackId: scene.trackId, difficultyId: DIFFICULTY, condition: scene.condition, time: scene.time });
    if (view.session?.grid?.event.id !== scene.eventId) problem = `the race ${scene.eventId} could not be started`;
    actions.launch?.();
    clock.stepTo(at);
    host.drawFrame();
  };

  /** Draws `settle` seconds of the race, then measures `seconds` of it, to the same moment whatever the frame rate. */
  const drive = async (variant: Variant, settle: number, seconds: number): Promise<Block> => {
    restart(variant, options.warmup);
    const from = options.warmup + settle;
    const to = from + seconds;
    const intervals: number[] = [];
    const cpu: number[] = [];
    const started = performance.now();
    let now = await nextFrame();
    // A new one for every block, so that no time of one reaches the next.
    timer = extension ? new CardTimer(gl, extension) : null;
    let measured = false;
    for (;;) {
      const next = await nextFrame();
      const elapsed = next - now;
      now = next;
      if (measured) intervals.push(elapsed);
      timer?.collect();
      if (clock.time >= to - EXACT) break;
      if (!game.ui.view.results && (game.sim.mode !== 'playing' || !game.ui.view.session)) {
        problem ??= 'the race was paused or left during the run, so this is not a normal result';
      }
      if (performance.now() - started > LIMIT) problem ??= 'a block took too long and was cut short';
      if (problem || game.ui.view.results) break;
      measured = seconds > 0 && clock.time >= from - EXACT;
      const end = measured || seconds === 0 ? to : from;
      if (measured) timer?.begin();
      const before = performance.now();
      const ahead = clock.time + clock.alpha * SIM_DT + elapsed / 1000;
      if (ahead >= end - EXACT) clock.stepTo(end);
      else clock.advance(elapsed / 1000);
      host.drawFrame();
      if (measured) {
        cpu.push(performance.now() - before);
        timer?.end();
      }
    }
    for (let waited = 0; timer && timer.waiting > 0 && waited < SETTLE_FRAMES; waited++) {
      await nextFrame();
      timer.collect();
    }
    const times = timer?.totals() ?? [];
    timer?.dispose();
    timer = null;
    return { variant: variant.name, card: times.length > 0 ? trimmedMean(times) : null, cardFrames: times.length, cpu: trimmedMean(cpu), intervals, s: game.sim.player.s };
  };

  let perBlock = options.settle + options.seconds + 1.5;
  const progress = (what: string, done: number) => {
    const left = (BLOCKS.length - done) * perBlock + (SCENES.length - index - 1) * (BLOCKS.length * perBlock + PAGE_SECONDS);
    const time = left < 60 ? 'under a minute left' : `about ${Math.round(left / 60)} min left`;
    box.show(`Scene ${index + 1} of ${SCENES.length}, ${what}, ${time}`, (index + done / BLOCKS.length) / SCENES.length);
  };

  progress('warming up', 0);
  // Every shader and target that a variant needs is made before anything is measured.
  for (const variant of VARIANTS) await drive(variant, Math.min(WARM, options.settle), 0);

  const blocks: Block[] = [];
  const began = performance.now();
  for (const variant of BLOCKS) {
    progress(variant.name, blocks.length);
    const block = await drive(variant, options.settle, options.seconds);
    // For checking that the blocks see the same road.
    console.debug(`block ${blocks.length + 1} ${scene.id} ${variant.name}: s ${block.s.toFixed(3)}, ${block.intervals.length} frames, ${render.stats.drawCalls} draws, ${render.stats.triangles} triangles`);
    blocks.push(block);
    perBlock = (performance.now() - began) / blocks.length / 1000;
    if (problem) break;
  }

  progress('taking pictures', BLOCKS.length);
  const blur = settings.motionBlur;
  for (const variant of VARIANTS) {
    await nextFrame();
    // Sharp, so that only the variant differs.
    settings.motionBlur = 0;
    restart(variant, options.warmup + Math.min(PICTURE_AT, options.seconds));
    // In the same task as the drawing, after which the canvas is empty again.
    const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    await keepPicture(scene.id, variant.name, picture);
  }
  settings.motionBlur = blur;
  render.setTrials(new Set());

  const comparison = compare(blocks);
  if (!problem && !comparison) problem = 'not every variant could be driven';
  const result: SceneResult = { id: scene.id, problem, restarted: carry.restarted, measured: null, comparison };
  // A rate that the frames outrun is not the screen's.
  const steady = fasterThanRefresh(blocks.flatMap((block) => block.intervals), machine.refresh) ? { ...machine, refresh: null } : machine;
  const next: Carry = { results: [...carry.results, result], machine: steady, restarted: false, startedOver: carry.startedOver };
  let failed = '';
  if (next.results.length < SCENES.length) {
    if (keepCarry(() => sessionStorage, next, options, VERSION, Date.now())) {
      box.show(`Loading scene ${next.results.length + 1} of ${SCENES.length}`, next.results.length / SCENES.length);
      location.replace(address(next));
      return;
    }
    failed = 'This browser cannot carry results from one scene to the next, so the run ends here.';
  }
  // Stills the sound of the engine before the last picture.
  game.ui.actions.pause();
  host.drawFrame();
  const pictures: PictureSet[] = [];
  for (const { id, name } of SCENES) {
    const kept = new Map<string, Blob>();
    for (const variant of VARIANTS) {
      const picture = await readPicture(id, variant.name);
      if (picture) kept.set(variant.name, picture);
    }
    if (kept.size > 0) pictures.push({ name, pictures: kept });
  }
  phase = 'over';
  box.remove();
  document.removeEventListener('visibilitychange', onVisibility);
  resultScreen(steady, options, next, failed, {
    again: () => location.replace(startAddress(location.pathname, options)),
    back: leave,
  }, pictures);
}
