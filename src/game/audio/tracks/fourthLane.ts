import type { Part, Score } from '../score';

const THEME = 'D Fsm G A D Fsm G A D Fsm G A G A G A';
const BASS = 'r.r.r.r.r.r.r.o.';
const PLUCK = 'x..x..x...x..x..';
const AIR = { open: '..x...x...x...x.', shaker: 'g.g.g.g.g.g.g.g.' };
const BEAT = { kick: 'x...x...x...x...', clap: '....x.......x...' };
const FILL = { kick: 'x...x...x...x...', clap: '....x.......x.xx', tom: '..........x.x...' };

const TUNE = 'f#5/6 e5/2 d5/4 a4/4 | c#5/6 a4/2 f#4/4 a4/4 | b4/6 c#5/2 d5/4 g5/4 | e5/10 -/2 c#5/2 e5/2'
  + '| f#5/6 e5/2 d5/4 f#5/4 | a5/6 f#5/2 c#5/8 | d5/4 b4/2 d5/2 g5/4 f#5/4 | e5/12 -/4'
  + '| f#5/6 e5/2 d5/4 a4/4 | c#5/6 a4/2 f#4/4 a4/4 | b4/6 c#5/2 d5/4 g5/4 | e5/10 -/2 c#5/2 e5/2'
  + '| d5/4 b4/4 d5/4 g5/4 | a5/12 -/4 | b4/4 d5/4 g5/4 f#5/4 | e5/16';

const theme: Part = { name: 'theme', chords: THEME, bass: BASS, keys: PLUCK, melody: TUNE, drums: AIR, beat: BEAT, fill: FILL };

/** The open motorway: four on the floor, plucked chords and a wide lead. D major. */
export const fourthLane: Score = {
  id: 'fourth-lane',
  bpm: 118,
  scale: 'd e f# g a b c#',
  chords: {
    D: { bass: 'd2', pad: 'a3 d4 f#4' },
    Fsm: { bass: 'f#2', pad: 'a3 c#4 f#4' },
    G: { bass: 'g1', pad: 'b3 d4 g4' },
    A: { bass: 'a1', pad: 'a3 c#4 e4' },
    Bm: { bass: 'b1', pad: 'b3 d4 f#4' },
    Em: { bass: 'e2', pad: 'b3 e4 g4' },
  },
  parts: [
    { name: 'intro', chords: 'D D G G Bm Bm G A', bass: '..r...r...r...r.', keys: PLUCK, drums: AIR, fill: FILL },
    theme,
    {
      name: 'variation', chords: 'G A Bm Fsm G A D D Em G Bm Fsm Em G A A', bass: 'r..r..r.r..r..o.', keys: 'x.....x...x.x...',
      drums: AIR, beat: BEAT, fill: FILL,
      melody: 'd5/8 g5/8 | e5/8 a5/8 | f#5/6 e5/2 d5/8 | c#5/8 a4/8 | d5/8 g5/8 | c#5/8 e5/8 | d5/4 e5/4 f#5/8 | f#5/4 -/4 a4/4 d5/4'
        + '| e5/4 g5/4 b5/8 | b5/6 a5/2 g5/8 | f#5/8 b4/8 | c#5/12 -/4 | g5/4 f#5/2 g5/2 e5/8 | d5/4 g5/4 b5/8 | a5/8 e5/8 | c#5/8 e5/4 -/4',
    },
    {
      name: 'break', chords: 'Em Bm G A Em Bm G A', bass: 'r---------------', keys: '0.1.2.1.0.1.2.1.', fill: FILL,
      melody: 'g5/16 | f#5/16 | d5/16 | e5/16 | b4/8 e5/8 | d5/8 f#5/8 | g5/8 b4/8 | c#5/8 e5/8',
    },
    { ...theme, name: 'return' },
    {
      name: 'coda', chords: 'D A Bm G D A G A', bass: BASS, keys: PLUCK, drums: AIR, beat: BEAT, fill: FILL,
      melody: 'f#5/8 a5/8 | e5/8 c#5/8 | d5/8 f#5/8 | g5/8 d5/8 | f#5/8 a5/8 | a5/8 e5/8 | g5/8 d5/8 | e5/16',
    },
  ],
  tension: '0.0.0.0.0.0.0.0.',
  sounds: {
    pad: { wave: 'reed', level: 0.04, attack: 0.2, decay: 0.5, sustain: 0.8, release: 0.4, cutoff: 1500, detune: 11, spread: 0.9 },
    bass: { wave: 'sawtooth', level: 0.232, attack: 0.006, decay: 0.1, sustain: 0.45, release: 0.05, cutoff: 520, q: 2 },
    keys: { wave: 'sawtooth', level: 0.05, attack: 0.004, decay: 0.09, sustain: 0.05, release: 0.1, cutoff: 2300, echo: 0.25 },
    melody: { wave: 'sawtooth', level: 0.062, attack: 0.035, decay: 0.4, sustain: 0.7, release: 0.18, cutoff: 2800, detune: 14, spread: 0.6, echo: 0.3 },
    tension: { wave: 'square', level: 0.02, attack: 0.004, decay: 0.05, sustain: 0, release: 0.05, cutoff: 1600 },
  },
  kit: { drums: 0.47, beat: 0.64 },
  echo: { steps: 3, feedback: 0.3 },
};
