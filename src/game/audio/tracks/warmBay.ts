import type { Part, Score } from '../score';

const THEME = 'F Dm Gm Csus F Dm Bb Csus';
const BASS = 'r-----.r..f-....';
const SOFT = { hat: 'x.g.x.g.x.g.x.gg' };
const BEAT = { thud: 'x.........x.....', brush: '....x.......x...' };
const FILL = { thud: 'x.......x.......', brush: '....x.....g.x.gg' };
const COMP = '0.....2...1...3.';

/** Call and answer, each four bars long. */
const TUNE = 'c5/6 d5/2 e5/4 c5/4 | a4/10 -/2 a4/2 c5/2 | d5/6 c5/2 bb4/4 g4/4 | a4/4 g4/8 -/4'
  + '| c5/6 d5/2 e5/4 g5/4 | f5/6 e5/2 d5/4 c5/4 | d5/4 f5/2 d5/2 c5/4 a4/4 | d5/4 c5/12';

const theme: Part = { name: 'theme', chords: THEME, bass: BASS, keys: COMP, melody: TUNE, drums: SOFT, beat: BEAT, fill: FILL };

/** Menus and garage: unhurried, swung, electric piano and brushes. F major. */
export const warmBay: Score = {
  id: 'warm-bay',
  bpm: 84,
  swing: 0.16,
  scale: 'f g a bb c d e',
  chords: {
    F: { bass: 'f2', pad: 'a3 c4 e4 g4' },
    Dm: { bass: 'd2', pad: 'a3 c4 d4 f4' },
    Gm: { bass: 'g2', pad: 'bb3 d4 f4' },
    Csus: { bass: 'c2', pad: 'bb3 d4 f4 g4', colour: 'a' },
    Am: { bass: 'a1', pad: 'g3 c4 e4' },
    Bb: { bass: 'bb1', pad: 'a3 d4 f4', colour: 'c' },
    C: { bass: 'c2', pad: 'g3 c4 d4 e4' },
  },
  parts: [
    { name: 'intro', chords: 'F Am Bb Csus', bass: 'r---------------', keys: COMP, drums: SOFT, fill: FILL },
    theme,
    {
      name: 'bridge', chords: 'Bb Am Gm Am Bb Am Gm Csus', bass: 'r-------f---..r.', keys: '0...1...2.....1.', drums: SOFT, beat: BEAT, fill: FILL,
      melody: 'f5/8 -/2 d5/2 f5/4 | e5/8 c5/4 -/4 | d5/6 c5/2 d5/4 f5/4 | e5/12 -/4'
        + '| f5/8 -/2 d5/2 f5/4 | g5/6 e5/2 c5/8 | bb4/4 d5/4 f5/4 d5/4 | d5/6 c5/2 -/8',
    },
    {
      ...theme, name: 'variation', keys: '0..1..2...3..2..',
      melody: 'c5/4 d5/2 c5/2 e5/4 c5/2 a4/2 | a4/6 g4/2 a4/4 c5/2 d5/2 | d5/4 f5/2 d5/2 bb4/4 c5/2 g4/2 | a4/4 g4/4 -/4 g4/2 a4/2'
        + '| c5/4 d5/2 c5/2 e5/4 g5/2 a5/2 | f5/4 e5/2 f5/2 d5/4 c5/4 | d5/2 f5/2 d5/2 c5/2 a4/8 | d5/4 f5/4 c5/8',
    },
    { name: 'break', chords: 'Dm Bb Gm Csus', bass: 'r---------------', keys: '0.1.2.3...2.....' },
    { ...theme, name: 'return' },
    {
      name: 'coda', chords: 'Bb C Am Dm Gm C F Csus', bass: BASS, keys: COMP, drums: SOFT, beat: BEAT, fill: FILL,
      melody: 'd5/8 f5/8 | e5/8 d5/8 | c5/8 e5/8 | f5/12 -/4 | d5/8 bb4/8 | c5/8 d5/8 | c5/16 | -/16',
    },
  ],
  tension: '1...1...1...1...',
  sounds: {
    pad: { wave: 'organ', level: 0.032, attack: 0.3, decay: 0.5, sustain: 0.8, release: 0.5, cutoff: 1300, detune: 7, spread: 0.7 },
    bass: { wave: 'triangle', level: 0.209, attack: 0.012, decay: 0.5, sustain: 0.6, release: 0.12, cutoff: 500 },
    keys: { wave: 'sine', level: 0.081, attack: 0.006, decay: 0.7, sustain: 0.15, release: 0.3, cutoff: 3000, fm: { ratio: 1, index: 1.3, decay: 0.25 }, echo: 0.2 },
    melody: { wave: 'reed', level: 0.081, attack: 0.03, decay: 0.4, sustain: 0.7, release: 0.18, cutoff: 1900, detune: 6, echo: 0.3 },
    tension: { wave: 'triangle', level: 0.035, attack: 0.005, decay: 0.1, sustain: 0, release: 0.08, cutoff: 2400 },
  },
  kit: { drums: 0.47, beat: 0.57 },
  echo: { steps: 3, feedback: 0.3 },
};
