import type { Part, Score } from '../score';

const THEME = 'Em Cmaj Am D Em Cmaj G D';
const BASS = 'r---------..r-..';
const GLASS = '0.....1.....2...';
const TICK = { hat: 'g...x...g...x.g.' };
const HALF = { thud: 'x.........g.....', snare: '........x.......' };
const FILL = { thud: 'x.........g.....', snare: '........x.....g.', tom: '............x.x.' };

const theme: Part = {
  name: 'theme', chords: THEME, bass: BASS, keys: GLASS, drums: TICK, beat: HALF, fill: FILL,
  melody: 'b4/4 e5/4 g5/8 | f#5/4 e5/12 | e5/4 g5/4 b5/8 | a5/12 -/4 | b4/4 e5/4 g5/8 | f#5/4 g5/4 e5/8 | d5/8 b4/8 | d5/4 -/4 a4/8',
};

/** Snow: slow and wide, bells over a long pad and a half-time beat. E minor. */
export const hoarfrost: Score = {
  id: 'hoarfrost',
  bpm: 72,
  scale: 'e f# g a b c d',
  chords: {
    Em: { bass: 'e2', pad: 'b3 e4 g4' },
    Cmaj: { bass: 'c2', pad: 'b3 e4 g4', colour: 'f# d' },
    Am: { bass: 'a1', pad: 'c4 e4 g4', colour: 'b' },
    D: { bass: 'd2', pad: 'a3 d4 f#4' },
    G: { bass: 'g1', pad: 'b3 d4 g4' },
    Bm: { bass: 'b1', pad: 'a3 d4 f#4' },
  },
  parts: [
    { name: 'intro', chords: 'Em Cmaj Em Cmaj', bass: 'r---------------', keys: GLASS },
    theme,
    {
      name: 'bridge', chords: 'Am Em Cmaj G Am Em D Bm', bass: BASS, keys: '0...1...2...1...', drums: TICK, beat: HALF, fill: FILL,
      melody: 'c5/6 e5/2 a5/8 | g5/6 f#5/2 e5/8 | e5/12 -/4 | d5/8 g5/8 | c5/6 e5/2 a5/8 | b5/8 g5/8 | f#5/12 -/4 | d5/8 f#5/8',
    },
    {
      name: 'break', chords: 'Cmaj G Am Em Cmaj G Am Em', bass: 'r---------------', keys: '0..1..2..1......',
      melody: 'g5/8 e5/8 | d5/16 | e5/8 a4/8 | b4/16 | g5/8 b5/8 | b5/8 g5/8 | c5/8 e5/8 | e5/16',
    },
    {
      ...theme, name: 'variation', keys: '0..1..2..1..0...',
      melody: 'b4/2 e5/2 f#5/4 g5/8 | f#5/4 e5/8 d5/4 | e5/4 g5/2 a5/2 b5/8 | a5/8 f#5/4 -/4'
        + '| b4/2 e5/2 f#5/4 g5/8 | f#5/4 g5/4 b5/8 | d5/4 g5/4 b5/8 | a5/12 -/4',
    },
    {
      name: 'coda', chords: 'Em D Cmaj Bm Em D Am Bm', bass: BASS, keys: GLASS, drums: TICK, beat: HALF,
      melody: 'b4/16 | a4/16 | g4/8 e5/8 | f#5/16 | g5/8 e5/8 | f#5/8 d5/8 | e5/16 | d5/8 -/8',
    },
  ],
  tension: '0...0...0...0...',
  sounds: {
    pad: { wave: 'sawtooth', level: 0.023, attack: 1.1, decay: 1, sustain: 0.9, release: 1.4, cutoff: 1100, detune: 16, spread: 1 },
    bass: { wave: 'sine', level: 0.19, attack: 0.05, decay: 1, sustain: 0.8, release: 0.4, cutoff: 300 },
    keys: { wave: 'glass', level: 0.043, attack: 0.006, decay: 0.7, sustain: 0, release: 0.6, cutoff: 4000, echo: 0.5 },
    melody: { wave: 'sine', level: 0.081, attack: 0.006, decay: 1.2, sustain: 0.25, release: 0.9, cutoff: 4500, fm: { ratio: 3.5, index: 0.9, decay: 0.5 }, echo: 0.45 },
    tension: { wave: 'triangle', level: 0.05, attack: 0.006, decay: 0.16, sustain: 0, release: 0.1, cutoff: 1800 },
  },
  kit: { drums: 0.43, beat: 0.62 },
  echo: { steps: 6, feedback: 0.4 },
};
