import { musicName, type MusicTrackId } from '../../core/music';
import { savePreferences } from '../../core/preferences';
import type { FrameInfo, GameContext } from '../../core/types';
import type { MusicView, UiView } from '../../core/ui';
import { Jukebox } from './jukebox';
import { fittingTrack, Mood, readMoment, type Moment } from './mood';
import { Music } from './music';
import { Sequencer } from './sequencer';
import { Speaker } from './speaker';
import { Soundscape, type Weather } from './soundscape';
import { Synth } from './synth';
import { TRACKS } from './tracks';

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
  readonly music: Sequencer;
}

/** The music as far as the menus have a say in it. */
export interface MusicControls {
  readonly view: MusicView;
  skip(): void;
}

export interface Audio {
  /** Call every frame. */
  update(frame: FrameInfo): void;
  /** Null when there is no sound at all, as in a frozen frame. */
  readonly music: MusicControls | null;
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

/** `before` is the music of the sound device that this one replaces. */
function start(before: Sequencer | null): Running {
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
  const music = new Sequencer(new Music(synth, buses.music), TRACKS, before?.position ?? null);
  return { context, buses, scene: new Soundscape(synth, buses), music };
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
 * `volumes`, `weather` and `view`, which the music follows, are read every frame.
 */
export function createAudio(ctx: GameContext, volumes: () => Volumes, weather: () => Weather, view: () => UiView): Audio {
  let last = performance.now();
  // A frozen frame has no sound.
  if (ctx.params.t !== null) return { update() {}, music: null };

  let sequencer: Sequencer | null = null;
  const speaker = new Speaker(() => {
    const running = start(sequencer);
    sequencer = running.music;
    return running;
  });
  for (const type of ['keydown', 'pointerdown', 'touchend'] as const) window.addEventListener(type, () => speaker.wake(), { capture: true });
  document.addEventListener('visibilitychange', () => speaker.show(!document.hidden));
  // Headphones in or out.
  navigator.mediaDevices?.addEventListener('devicechange', () => speaker.devicesChanged());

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
  ctx.bus.on('game:contact', (e) => sim && speaker.current?.scene.contact(e, sim));
  ctx.bus.on('game:cone', (e) => sim && speaker.current?.scene.cone(e, sim));
  ctx.bus.on('game:honk', (e) => sim && speaker.current?.scene.honk(e, sim));
  ctx.bus.on('game:nearMiss', ({ combo }) => speaker.current?.scene.chime(combo));
  ctx.bus.on('game:banked', ({ times }) => speaker.current?.scene.chime(2 * times));

  // Differs from one visit to the next, or shuffle would always play the same order.
  const jukebox = new Jukebox(Date.now());
  const mood = new Mood();
  const moment: Moment = { run: null, map: ctx.track.map, waiting: false, starting: false, kmh: 0, heat: 0, bust: 0, lastLap: false, combo: 0 };
  let fitting: MusicTrackId = fittingTrack(moment);
  let track = jukebox.play(ctx.preferences.music, fitting);
  const played = () => (track = jukebox.played(ctx.preferences.music, fitting));
  const audible = () => !muted && volumes().music > 0 && volumes().master > 0;
  const shown = { track: musicName(track), on: audible() };
  const show = () => {
    shown.track = musicName(track);
    shown.on = audible();
  };

  const update = (frame: FrameInfo): void => {
    sim = frame.sim;
    const real = performance.now();
    const dt = Math.min(0.1, (real - last) / 1000);
    last = real;
    const now = view();
    readMoment(moment, frame.sim, now);
    fitting = fittingTrack(moment);
    track = jukebox.play(ctx.preferences.music, fitting);
    const levels = mood.update(moment, dt, track === 'warm-bay');
    show();
    const running = speaker.playing(dt);
    if (!running) return;
    const { buses, scene, music, context } = running;
    const level = volumes();
    for (const name of Object.keys(buses) as (keyof Volumes)[]) {
      // Squared, because loudness is not linear: half way on the slider should sound like half.
      buses[name].gain.setTargetAtTime(name === 'master' && muted ? 0 : level[name] ** 2, context.currentTime, 0.05);
    }
    const live = sim.mode === 'playing' || sim.mode === 'crashed' || now.replay?.paused === false;
    scene.update(sim, live, weather(), dt);
    music.update(context.currentTime, track, levels, !shown.on, played);
  };

  return {
    update,
    music: {
      view: shown,
      skip() {
        const choice = jukebox.skip(ctx.preferences.music, fitting);
        if (choice !== ctx.preferences.music) {
          ctx.preferences.music = choice;
          savePreferences(ctx.preferences);
        }
        track = jukebox.play(choice, fitting);
        show();
      },
    },
  };
}
