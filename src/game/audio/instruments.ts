import { Rng } from '../../core/rng';
import type { Drum } from './score';

/** The drums and waveforms of the music, worked out once while the game loads. There are no sound files. */

const HARMONICS = {
  organ: [1, 0.5, 0.22, 0, 0.1, 0, 0.04],
  glass: [1, 0, 0.32, 0, 0, 0.18, 0, 0.08],
  reed: [1, 0.6, 0.38, 0.24, 0.15, 0.09, 0.06, 0.04],
} as const;

export function waveTable(ctx: BaseAudioContext, name: keyof typeof HARMONICS): PeriodicWave {
  const imag = Float32Array.from([0, ...HARMONICS[name]]);
  return ctx.createPeriodicWave(new Float32Array(imag.length), imag);
}

interface Make {
  readonly seconds: number;
  /** A sample at time `t`; `noise` is white, -1..1. */
  readonly at: (t: number, noise: () => number) => number;
}

const fall = (t: number, seconds: number) => Math.exp(-t / seconds);
const sine = (cycles: number) => Math.sin(2 * Math.PI * cycles);

/** White noise with the lows taken out: the more `sharp`, the higher what is left. */
function high(sharp: number): (x: number) => number {
  let low = 0;
  return (x) => x - (low += (x - low) * (1 - sharp));
}

/** And with the highs taken out. */
function soft(share: number): (x: number) => number {
  let low = 0;
  return (x) => (low += (x - low) * share);
}

/** A sine that falls from one pitch to another, which its own time constant. */
const drop = (t: number, from: number, to: number, seconds: number) => sine(to * t + (from - to) * seconds * (1 - fall(t, seconds)));

const SOUNDS: Readonly<Record<Drum, () => Make>> = {
  kick: () => ({ seconds: 0.3, at: (t) => 0.9 * drop(t, 140, 46, 0.035) * fall(t, 0.09) }),
  thud: () => ({ seconds: 0.3, at: (t) => 0.7 * drop(t, 90, 44, 0.04) * fall(t, 0.08) * Math.min(1, t / 0.008) }),
  snare: () => {
    const top = high(0.5);
    const round = soft(0.6);
    return { seconds: 0.22, at: (t, noise) => 0.42 * round(top(noise())) * fall(t, 0.055) + 0.3 * drop(t, 240, 175, 0.02) * fall(t, 0.035) };
  },
  clap: () => {
    const top = high(0.6);
    const round = soft(0.45);
    // Three hands a little apart, then the room.
    return { seconds: 0.22, at: (t, noise) => 0.55 * round(top(noise())) * (t < 0.027 ? fall(t % 0.009, 0.003) : fall(t - 0.027, 0.05)) };
  },
  rim: () => ({ seconds: 0.06, at: (t) => 0.28 * (sine(1650 * t) + 0.5 * sine(430 * t)) * fall(t, 0.008) }),
  brush: () => {
    const top = high(0.7);
    const round = soft(0.35);
    return { seconds: 0.25, at: (t, noise) => 0.45 * round(top(noise())) * fall(t, 0.07) * Math.min(1, t / 0.015) };
  },
  hat: () => {
    const top = high(0.1);
    const round = soft(0.75);
    return { seconds: 0.06, at: (t, noise) => 0.2 * round(top(top(noise()))) * fall(t, 0.012) };
  },
  open: () => {
    const top = high(0.15);
    const round = soft(0.7);
    return { seconds: 0.25, at: (t, noise) => 0.16 * round(top(noise())) * fall(t, 0.07) };
  },
  shaker: () => {
    const top = high(0.3);
    const round = soft(0.6);
    return { seconds: 0.1, at: (t, noise) => 0.18 * round(top(noise())) * Math.min(1, t / 0.02) * fall(t, 0.025) };
  },
  tom: () => ({ seconds: 0.3, at: (t) => 0.5 * drop(t, 190, 105, 0.05) * fall(t, 0.08) }),
};

export function drumSound(ctx: BaseAudioContext, drum: Drum): AudioBuffer {
  const { seconds, at } = SOUNDS[drum]();
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.round(seconds * rate), rate);
  const data = buffer.getChannelData(0);
  const rng = new Rng(11).fork(drum);
  const noise = () => rng.next() * 2 - 1;
  // The end is brought to nothing, so that it does not click.
  const tail = 0.01 * rate;
  for (let i = 0; i < data.length; i++) data[i] = at(i / rate, noise) * Math.min(1, (data.length - i) / tail);
  return buffer;
}
