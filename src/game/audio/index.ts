import type { FrameInfo, GameContext } from '../../core/types';
import { Music } from './music';
import { Soundscape, type Weather } from './soundscape';
import { Synth } from './synth';

/** 0..1 each; the names match the sliders in the settings. */
export interface Volumes {
  master: number;
  engine: number;
  effects: number;
  ambience: number;
  music: number;
}

interface Running {
  readonly context: AudioContext;
  readonly buses: Readonly<Record<keyof Volumes, GainNode>>;
  readonly scene: Soundscape;
  readonly music: Music;
}

function start(): Running {
  const context = new AudioContext({ latencyHint: 'interactive' });
  const synth = new Synth(context);
  // Catches the peaks when a crash, the boost and the wind come together.
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.18;
  limiter.connect(context.destination);
  const master = synth.gain(0, limiter);
  const buses = {
    master,
    engine: synth.gain(1, master),
    effects: synth.gain(1, master),
    ambience: synth.gain(1, master),
    music: synth.gain(1, master),
  };
  return { context, buses, scene: new Soundscape(synth, buses), music: new Music(synth, buses.music) };
}

/**
 * All sound of the game. Browsers allow audio only after a key press or click, so it starts with the first one.
 * `volumes` and `weather` are read every frame.
 */
export function createAudio(ctx: GameContext, volumes: () => Volumes, weather: () => Weather): (frame: FrameInfo) => void {
  let running: Running | null = null;
  let last = performance.now();
  // A frozen frame has no sound.
  if (ctx.params.t !== null) return () => {};

  const wake = () => {
    running ??= start();
    void running.context.resume();
  };
  for (const type of ['keydown', 'pointerdown', 'touchend'] as const) window.addEventListener(type, wake, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void running?.context.suspend();
    else void running?.context.resume();
  });

  let sim: FrameInfo['sim'] | null = null;
  ctx.bus.on('game:contact', (e) => sim && running?.scene.contact(e, sim));
  ctx.bus.on('game:honk', (e) => sim && running?.scene.honk(e, sim));
  ctx.bus.on('game:nearMiss', (e) => running?.scene.nearMiss(e));

  return (frame) => {
    sim = frame.sim;
    const real = performance.now();
    const dt = Math.min(0.1, (real - last) / 1000);
    last = real;
    if (!running || running.context.state !== 'running') return;
    const { buses, scene, music, context } = running;
    const level = volumes();
    for (const name of Object.keys(buses) as (keyof Volumes)[]) {
      // Squared, because loudness is not linear: half way on the slider should sound like half.
      buses[name].gain.setTargetAtTime(level[name] ** 2, context.currentTime, 0.05);
    }
    const live = sim.mode === 'playing' || sim.mode === 'crashed';
    scene.update(sim, live, weather(), dt);
    music.update(live ? 0.3 + 0.7 * sim.feel.speed : 0);
  };
}
