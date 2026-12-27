import type { Part, Score } from '../score';

const THEME = 'Am F C G Am F Dm Em';
const BASS = 'r-.r-.r.r-.r.r.r';
const ARP = '0213023102132031';
const HATS = { hat: 'x.g.x.g.x.g.x.g.' };
const BEAT = { kick: 'x......x..x.....', snare: '....x.......x...' };
const FILL = { kick: 'x......x..x.....', snare: '....x.......x.gx' };

/** A figure of three, three and two, asked and answered over sixteen bars. */
const TUNE = 'e5/3 e5/3 d5/2 e5/4 a4/4 | c5/6 a4/2 -/4 a4/2 c5/2 | e5/3 e5/3 d5/2 e5/4 g4/4 | d5/10 -/6'
  + '| e5/3 e5/3 d5/2 e5/4 g5/4 | f5/6 e5/2 c5/8 | d5/3 d5/3 e5/2 f5/4 d5/4 | e5/4 d5/2 b4/10'
  + '| e5/3 e5/3 d5/2 e5/4 a4/4 | c5/6 a4/2 -/4 c5/2 d5/2 | e5/3 e5/3 d5/2 e5/4 g5/4 | d5/6 b4/2 g4/8'
  + '| a5/3 a5/3 g5/2 e5/8 | f5/6 g5/2 a5/8 | f5/4 e5/4 d5/4 e5/4 | e5/12 -/4';

const theme: Part = { name: 'theme', chords: `${THEME} ${THEME}`, bass: BASS, keys: ARP, melody: TUNE, drums: HATS, beat: BEAT, fill: FILL };

/** The night drive through the city: a pulsing bass, an echoing arpeggio and a broken beat. A minor. */
export const sodiumRain: Score = {
  id: 'sodium-rain',
  bpm: 104,
  scale: 'a b c d e f g',
  chords: {
    Am: { bass: 'a1', pad: 'a3 c4 e4', keys: 'a3 c4 e4 a4' },
    F: { bass: 'f1', pad: 'a3 c4 f4', keys: 'a3 c4 f4 a4' },
    C: { bass: 'c2', pad: 'g3 c4 e4', keys: 'g3 c4 e4 g4' },
    G: { bass: 'g1', pad: 'g3 b3 d4', keys: 'g3 b3 d4 g4' },
    Dm: { bass: 'd2', pad: 'a3 d4 f4', keys: 'a3 d4 f4 a4' },
    Em: { bass: 'e2', pad: 'g3 b3 e4', keys: 'g3 b3 e4 g4' },
    Dm7: { bass: 'd2', pad: 'a3 c4 d4 f4' },
    Fmaj7: { bass: 'f1', pad: 'a3 c4 e4' },
  },
  parts: [
    { name: 'intro', chords: 'Am F C G Am F C G', bass: BASS, keys: ARP, drums: HATS, fill: FILL },
    theme,
    {
      name: 'variation', chords: 'F G Em Am F G Am Am F G Em Am F G Am Am', bass: 'r-.o..r.r-.r..o.', keys: '0.21.3.20.21.3.2',
      drums: { hat: 'x.g.x.g.x.g.x.g.', shaker: '..g...g...g...g.' }, beat: BEAT, fill: FILL,
      melody: 'a4/2 c5/2 f5/6 e5/2 c5/4 | d5/12 -/4 | g4/2 b4/2 e5/6 d5/2 b4/4 | c5/12 -/4'
        + '| a4/2 c5/2 f5/6 g5/2 a5/4 | g5/6 d5/2 -/8 | e5/3 e5/3 d5/2 e5/4 c5/4 | a4/8 -/8'
        + '| c5/4 f5/4 a5/6 g5/2 | g5/4 d5/4 g5/6 b5/2 | b5/6 a5/2 g5/4 e5/4 | a5/12 -/4'
        + '| f5/3 f5/3 e5/2 c5/8 | d5/3 d5/3 b4/2 d5/8 | e5/8 c5/4 d5/4 | e5/16',
    },
    {
      name: 'break', chords: 'Dm7 Am Fmaj7 Em Dm7 Am Fmaj7 Em', bass: 'r---------------', keys: '0...1...2...1...',
      melody: 'f5/16 | e5/16 | e5/8 c5/8 | b4/16 | a4/8 d5/8 | c5/8 e5/8 | a4/8 c5/8 | b4/8 -/8',
    },
    { ...theme, name: 'return', drums: { hat: 'x.g.x.g.x.g.x.g.', open: '..............x.' } },
  ],
  tension: '0.0.0.0.0.0.0.0.',
  sounds: {
    pad: { wave: 'sawtooth', level: 0.041, attack: 0.5, decay: 0.6, sustain: 0.85, release: 0.6, cutoff: 900, detune: 12, spread: 0.8 },
    bass: { wave: 'sawtooth', level: 0.246, attack: 0.008, decay: 0.15, sustain: 0.5, release: 0.06, cutoff: 420, q: 3 },
    keys: { wave: 'square', level: 0.052, attack: 0.005, decay: 0.12, sustain: 0.12, release: 0.08, cutoff: 1800, echo: 0.45 },
    melody: { wave: 'sawtooth', level: 0.072, attack: 0.02, decay: 0.3, sustain: 0.65, release: 0.15, cutoff: 2400, detune: 10, spread: 0.3, echo: 0.3 },
    tension: { wave: 'square', level: 0.022, attack: 0.004, decay: 0.05, sustain: 0, release: 0.05, cutoff: 1400 },
  },
  kit: { drums: 0.51, beat: 0.68 },
  echo: { steps: 3, feedback: 0.34 },
};
