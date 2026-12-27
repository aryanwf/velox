import type { Part, Score } from '../score';

const THEME = 'Em Em F F Em Em Dm F';
const RUN = 'r.rr.r.or.rr.r.o';
const STAB = '...x......x.....';
const HATS = { hat: 'xgxgxgxgxgxgxgxg' };
const BROKEN = { kick: 'x.....x...x.....', snare: '....x.......x..g' };
const FILL = { kick: 'x.....x.........', snare: '....x...x.g.xgxx', tom: '........x.x.....' };

const TUNE = 'e5/2 e5/2 -/2 g5/2 -/2 e5/2 d5/4 | b4/6 -/2 d5/4 b4/4 | c5/2 c5/2 -/2 f5/2 -/2 e5/2 c5/4 | a4/12 -/4'
  + '| e5/2 e5/2 -/2 g5/2 -/2 e5/2 d5/4 | b4/6 -/2 d5/4 g5/4 | f5/2 f5/2 -/2 a5/2 -/2 f5/2 d5/4 | f5/8 c5/8'
  + '| e5/2 e5/2 -/2 g5/2 -/2 e5/2 d5/4 | b4/6 -/2 d5/4 b4/4 | c5/2 c5/2 -/2 f5/2 -/2 e5/2 c5/4 | a4/12 -/4'
  + '| e5/2 e5/2 -/2 g5/2 -/2 a5/2 b5/4 | g5/6 -/2 e5/4 d5/4 | a5/6 f5/2 d5/8 | c5/8 f5/8';

const theme: Part = { name: 'theme', chords: `${THEME} ${THEME}`, bass: RUN, keys: STAB, melody: TUNE, drums: HATS, beat: BROKEN, fill: FILL };

/** The chase: fast, a breaking beat, a snarling bass and short calls over it. E phrygian. */
export const searchlight: Score = {
  id: 'searchlight',
  bpm: 138,
  scale: 'e f g a b c d',
  chords: {
    Em: { bass: 'e2', pad: 'g3 b3 e4', colour: 'd' },
    F: { bass: 'f2', pad: 'a3 c4 f4', colour: 'e' },
    Dm: { bass: 'd2', pad: 'a3 d4 f4' },
    C: { bass: 'c2', pad: 'g3 c4 e4' },
    Am: { bass: 'a1', pad: 'a3 c4 e4' },
  },
  parts: [
    { name: 'intro', chords: 'Em Em F Em Em Em F F', bass: RUN, drums: HATS, fill: FILL },
    theme,
    {
      name: 'bridge', chords: 'Am Am F F Dm Dm Em Em Am Am F F Dm Dm Em Em', bass: 'r.r.r.r.r.r.r.o.', keys: 'x.......x.......',
      drums: HATS, beat: BROKEN, fill: FILL,
      melody: 'a5/8 e5/8 | c5/4 e5/4 a5/8 | a5/8 f5/8 | c5/12 -/4 | d5/8 a4/8 | d5/4 f5/4 a5/8 | g5/8 e5/8 | b4/12 -/4'
        + '| a5/6 g5/2 e5/8 | c5/4 e5/4 a5/4 b5/4 | c6/8 a5/8 | f5/12 -/4 | a5/6 f5/2 d5/8 | d5/4 f5/4 a5/4 d5/4 | e5/8 g5/8 | b5/12 -/4',
    },
    {
      ...theme, name: 'variation', keys: '...x..x...x...x.',
      melody: 'e5/3 e5/3 g5/2 e5/4 d5/4 | b4/2 d5/2 b4/2 -/2 d5/4 b4/4 | c5/3 c5/3 f5/2 e5/4 c5/4 | a4/6 c5/2 a4/8'
        + '| e5/3 e5/3 g5/2 b5/4 a5/4 | g5/6 e5/2 d5/8 | f5/3 f5/3 a5/2 f5/4 d5/4 | c5/8 f5/8',
    },
    {
      name: 'break', chords: 'C Dm F Em C Dm F Em', bass: 'r---------------', keys: 'x-------........', drums: { rim: '....g.......g...' }, fill: FILL,
      melody: 'e5/16 | f5/16 | c5/8 a4/8 | b4/16 | g5/16 | a5/16 | a5/8 f5/8 | e5/16',
    },
    { ...theme, name: 'return' },
  ],
  tension: '0.0.0.0.0.0.0.0.',
  sounds: {
    pad: { wave: 'sawtooth', level: 0.04, attack: 0.15, decay: 0.4, sustain: 0.8, release: 0.3, cutoff: 750, detune: 18, spread: 1 },
    bass: { wave: 'sawtooth', level: 0.217, attack: 0.005, decay: 0.07, sustain: 0.35, release: 0.04, cutoff: 480, q: 6 },
    keys: { wave: 'reed', level: 0.056, attack: 0.005, decay: 0.12, sustain: 0.15, release: 0.1, cutoff: 1700, echo: 0.3 },
    melody: { wave: 'square', level: 0.059, attack: 0.012, decay: 0.25, sustain: 0.6, release: 0.09, cutoff: 2300, detune: 9, spread: 0.4, echo: 0.3 },
    tension: { wave: 'sawtooth', level: 0.022, attack: 0.004, decay: 0.04, sustain: 0, release: 0.04, cutoff: 1700 },
  },
  kit: { drums: 0.47, beat: 0.68 },
  echo: { steps: 3, feedback: 0.32 },
};
