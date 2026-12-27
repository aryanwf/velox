import type { MusicTrackId } from '../../core/music';

/**
 * How a track is written down, and how it becomes notes. All tracks are in four beats to the bar, counted in
 * sixteenths (steps). Notes are written as `c4`, `f#3` or `bb2`.
 */

/** Each has a volume of its own, so that the music can build up and thin out. */
export const LAYERS = ['pad', 'bass', 'keys', 'melody', 'drums', 'beat', 'tension'] as const;
export type Layer = (typeof LAYERS)[number];

export const BAR = 16;

export const DRUMS = ['kick', 'thud', 'snare', 'clap', 'rim', 'brush', 'hat', 'open', 'shaker', 'tom'] as const;
export type Drum = (typeof DRUMS)[number];

export interface Chord {
  /** The root that the bass plays. */
  readonly bass: string;
  /** The notes of the pad, lowest first. */
  readonly pad: string;
  /** The notes that `keys` and `tension` choose from; the pad's when left out. */
  readonly keys?: string;
  /** Further notes, without octave, that the melody may rest on over this chord. */
  readonly colour?: string;
}

/** One string of steps per drum: `x` hits, `g` hits softly, `.` rests. */
export type Kit = Partial<Record<Drum, string>>;

/**
 * A section of a track. Patterns are one or two bars long and repeat through the part; a layer without a pattern is
 * silent in it.
 */
export interface Part {
  readonly name: string;
  /** One chord per bar, by the names of Score.chords. Its count is the length of the part. */
  readonly chords: string;
  /** `x` strikes the whole chord, `-` holds it. Left out: held for the whole bar. */
  readonly pad?: string;
  /** `r` root, `o` the octave above, `f` the fifth above, `-` holds, `.` rests. */
  readonly bass?: string;
  /** A digit plays that note of the chord's keys, `x` all of them. */
  readonly keys?: string;
  /** Bars separated by `|`, each of 16 steps: `e5/4` is a note of four steps, `-/2` a rest. Repeats through the part. */
  readonly melody?: string;
  readonly drums?: Kit;
  readonly beat?: Kit;
  /** Takes the place of the drums in the last bar, to lead into what follows. */
  readonly fill?: Kit;
}

/** The sound of one layer. Times are in seconds. */
export interface Tone {
  readonly wave: OscillatorType | 'organ' | 'glass' | 'reed';
  readonly level: number;
  readonly attack: number;
  /** Time constant with which the note settles at `sustain`. */
  readonly decay: number;
  /** 0..1 of the level. */
  readonly sustain: number;
  readonly release: number;
  /** Low-pass over the layer. */
  readonly cutoff: number;
  readonly q?: number;
  /** A second oscillator this many cents away. */
  readonly detune?: number;
  /** 0..1, how far the two are set apart to the left and right. */
  readonly spread?: number;
  /** Frequency modulation by a sine at `ratio` times the note, dying down to a fifth with time constant `decay`. */
  readonly fm?: { readonly ratio: number; readonly index: number; readonly decay: number };
  /** 0..1 sent into the echo. */
  readonly echo?: number;
}

export type Pitched = Exclude<Layer, 'drums' | 'beat'>;

export interface Score {
  readonly id: MusicTrackId;
  readonly bpm: number;
  /** How late every second sixteenth comes, as a share of a step. */
  readonly swing?: number;
  /** The notes of the key, without octaves. Every pitch in the track is one of them. */
  readonly scale: string;
  readonly chords: Readonly<Record<string, Chord>>;
  /** Played in this order, then again from the first. */
  readonly parts: readonly Part[];
  /** Like Part.keys, an octave up; joins in when things get tight. */
  readonly tension: string;
  readonly sounds: Readonly<Record<Pitched, Tone>>;
  /** Volume of the two drum layers. */
  readonly kit: { readonly drums: number; readonly beat: number };
  /** Steps between two echoes, and how much of each comes back. */
  readonly echo: { readonly steps: number; readonly feedback: number };
}

export interface Note {
  /** Index into LAYERS. */
  readonly layer: number;
  /** MIDI number; 0 for a drum. */
  readonly pitch: number;
  readonly drum: Drum | null;
  readonly steps: number;
  /** 0..1 */
  readonly velocity: number;
}

export interface Track {
  readonly id: MusicTrackId;
  readonly score: Score;
  /** Seconds per step. */
  readonly step: number;
  /** Steps before the track starts again. */
  readonly length: number;
  /** What starts at each step. */
  readonly notes: readonly (readonly Note[])[];
}

const SEMITONES: Readonly<Record<string, number>> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** 0..11 of a note without an octave. */
export function pitchClass(name: string): number {
  const base = SEMITONES[name[0]!];
  const shift = name.length === 1 ? 0 : name[1] === '#' ? 1 : name[1] === 'b' ? -1 : NaN;
  if (base === undefined || name.length > 2 || Number.isNaN(shift)) throw new Error(`Not a note: ${name}`);
  return (base + shift + 12) % 12;
}

/** `a4` is 69. */
export function midi(name: string): number {
  const octave = Number(name.slice(-1));
  if (!Number.isInteger(octave)) throw new Error(`Not a note: ${name}`);
  return 12 * (octave + 1) + pitchClass(name.slice(0, -1));
}

export const frequency = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

export const words = (text: string): string[] => text.trim().split(/\s+/);

/** How many steps the sign at `from` lasts, with the `-` behind it. */
const held = (pattern: string, from: number): number => {
  let to = from + 1;
  while (pattern[to] === '-') to++;
  return to - from;
};

interface Sung {
  readonly at: number;
  readonly pitch: number;
  readonly steps: number;
}

function melodyBars(melody: string): Sung[][] {
  return melody.split('|').map((bar) => {
    let at = 0;
    const notes: Sung[] = [];
    for (const token of words(bar)) {
      const [name, length] = token.split('/');
      const steps = Number(length);
      if (!Number.isInteger(steps) || steps < 1) throw new Error(`No length: ${token}`);
      if (name !== '-') notes.push({ at, pitch: midi(name!), steps });
      at += steps;
    }
    if (at !== BAR) throw new Error(`A bar of ${at} steps: ${bar}`);
    return notes;
  });
}

export function compile(score: Score): Track {
  const notes: Note[][] = [];
  const add = (step: number, layer: Layer, pitch: number, steps: number, velocity = 1, drum: Drum | null = null) =>
    notes[step]!.push({ layer: LAYERS.indexOf(layer), pitch, drum, steps, velocity });

  for (const part of score.parts) {
    const chords = words(part.chords).map((name) => {
      const chord = score.chords[name];
      if (!chord) throw new Error(`${score.id}: no chord ${name}`);
      return chord;
    });
    const melody = part.melody ? melodyBars(part.melody) : null;
    chords.forEach((chord, bar) => {
      const start = notes.length;
      for (let i = 0; i < BAR; i++) notes.push([]);
      const pad = words(chord.pad).map(midi);
      const keys = chord.keys ? words(chord.keys).map(midi) : pad;
      const root = midi(chord.bass);
      /** The sign of a pattern at a step of this bar. */
      const each = (pattern: string | undefined, run: (sign: string, step: number, steps: number) => void) => {
        if (!pattern) return;
        const from = (bar * BAR) % pattern.length;
        for (let i = 0; i < BAR; i++) {
          const sign = pattern[from + i]!;
          if (sign !== '.' && sign !== '-') run(sign, start + i, Math.min(held(pattern, from + i), BAR - i));
        }
      };
      const chordNotes = (sign: string): number[] => (sign === 'x' ? keys : [keys[Number(sign) % keys.length]!]);

      each(part.pad ?? 'x---------------', (_, step, steps) => pad.forEach((pitch) => add(step, 'pad', pitch, steps)));
      each(part.bass, (sign, step, steps) => add(step, 'bass', root + (sign === 'o' ? 12 : sign === 'f' ? 7 : 0), steps));
      each(part.keys, (sign, step, steps) => chordNotes(sign).forEach((pitch) => add(step, 'keys', pitch, steps, (step - start) % 4 === 0 ? 1 : 0.8)));
      each(score.tension, (sign, step, steps) => chordNotes(sign).forEach((pitch) => add(step, 'tension', pitch + 12, steps, (step - start) % 4 === 0 ? 1 : 0.7)));
      for (const { at, pitch, steps } of melody ? melody[bar % melody.length]! : []) add(start + at, 'melody', pitch, steps);

      const filling = part.fill && bar === chords.length - 1;
      for (const layer of ['drums', 'beat'] as const) {
        const own = part[layer];
        // The fill belongs to the beat; the lighter drums make room only where it uses the same sound.
        const kit = filling ? (layer === 'beat' ? { ...own, ...part.fill } : Object.fromEntries(Object.entries(own ?? {}).filter(([drum]) => !(drum in part.fill!)))) : own;
        for (const [drum, pattern] of Object.entries(kit ?? {}) as [Drum, string][]) {
          each(pattern, (sign, step) => add(step, layer, 0, 1, sign === 'g' ? 0.4 : 1, drum));
        }
      }
    });
  }
  return { id: score.id, score, step: 60 / score.bpm / 4, length: notes.length, notes };
}
