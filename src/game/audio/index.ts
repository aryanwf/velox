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

/** Everything goes through this last: a limiter, then a soft ceiling for the peaks that get past it. */
export function createOutput(context: BaseAudioContext): AudioNode {
  // Catches the peaks when a crash, the boost and the wind come together.
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.18;
  const ceiling = context.createWaveShaper();
  // Unchanged up to 0.7, then bending towards 0.98, which it never passes.
  ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => {
    const x = i / 1024 - 1;
    const over = Math.abs(x) - 0.7;
    return over <= 0 ? x : Math.sign(x) * (0.7 + 0.28 * Math.tanh(over / 0.28));
  });
  limiter.connect(ceiling);
  ceiling.connect(context.destination);
  const trim = context.createGain();
  trim.gain.value = 0.8;
  trim.connect(limiter);
  return trim;
}

function start(): Running {
  const context = new AudioContext({ latencyHint: 'interactive' });
  const synth = new Synth(context);
  const master = synth.gain(0, createOutput(context));
  const buses = {
    master,
    engine: synth.gain(1, master),
    effects: synth.gain(1, master),
    ambience: synth.gain(1, master),
    music: synth.gain(1, master),
  };
  return { context, buses, scene: new Soundscape(synth, buses), music: new Music(synth, buses.music) };
}

const MUTED = 'nsr-muted';

function wasMuted(): boolean {
  try {
    return localStorage.getItem(MUTED) === '1';
  } catch {
    return false;
  }
}

/**
 * All sound of the game. M mutes it, also for the next visit. Browsers allow audio only after a key press or click, so it starts with the first one.
 * It is built while the game loads, silent until then: opening the sound device takes some 150 ms, which would be a jolt in a race.
 * `volumes` and `weather` are read every frame, and `watching` says whether a replay is running.
 */
export function createAudio(ctx: GameContext, volumes: () => Volumes, weather: () => Weather, watching: () => boolean): (frame: FrameInfo) => void {
  let running: Running | null = null;
  let last = performance.now();
  // A frozen frame has no sound.
  if (ctx.params.t !== null) return () => {};

  /** Whether the player has pressed anything yet. */
  let allowed = false;
  try {
    running = start();
    // Some browsers would let it play at once on pages that are visited often.
    void running.context.suspend();
  } catch {
    // Tried again with the first key.
  }
  const wake = () => {
    allowed = true;
    running ??= start();
    if (running.context.state !== 'running') void running.context.resume();
  };
  for (const type of ['keydown', 'pointerdown', 'touchend'] as const) window.addEventListener(type, wake, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void running?.context.suspend();
    else if (allowed) void running?.context.resume();
  });

  let muted = wasMuted();
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as Element | null)?.closest?.('input, select, textarea')) return;
    // The player's own binding wins.
    if (Object.values(ctx.preferences.keys).some((codes) => codes.includes('KeyM'))) return;
    muted = !muted;
    try {
      localStorage.setItem(MUTED, muted ? '1' : '0');
    } catch {
      // Private windows may refuse storage.
    }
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
      buses[name].gain.setTargetAtTime(name === 'master' && muted ? 0 : level[name] ** 2, context.currentTime, 0.05);
    }
    const live = sim.mode === 'playing' || sim.mode === 'crashed' || watching();
    scene.update(sim, live, weather(), dt);
    music.update(live ? 0.3 + 0.7 * sim.feel.speed : 0);
  };
}
