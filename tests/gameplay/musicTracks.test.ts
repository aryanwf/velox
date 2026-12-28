import { describe, expect, it } from 'vitest';
import { MUSIC_TRACKS } from '../../src/core/music';
import { VOICES } from '../../src/game/audio/music';
import { BAR, LAYERS, midi, pitchClass, words, type Note } from '../../src/game/audio/score';
import { AHEAD } from '../../src/game/audio/sequencer';
import { TRACKS } from '../../src/game/audio/tracks';

const tracks = MUSIC_TRACKS.map(({ id }) => TRACKS[id]);

/** The chord and part of every bar. */
const barsOf = (track: (typeof tracks)[number]) =>
  track.score.parts.flatMap((part) => words(part.chords).map((name) => ({ part: part.name, name, chord: track.score.chords[name]! })));

/** Every pitched note of one round and the first bar of the next, in the order they start. */
function pitched(track: (typeof tracks)[number]) {
  const out: { from: number; to: number; note: Note }[] = [];
  for (let step = 0; step < track.length + BAR; step++) {
    for (const note of track.notes[step % track.length]!) if (!note.drum) out.push({ from: step, to: step + note.steps, note });
  }
  return out;
}

describe('the music tracks', () => {
  it.each(tracks)('$id runs for two minutes or more before it repeats, in parts that change', (track) => {
    expect(track.length * track.step).toBeGreaterThanOrEqual(120);
    expect(track.length % BAR).toBe(0);
    expect(new Set(track.score.parts.map((p) => p.name)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(track.score.parts.map((p) => p.chords)).size).toBeGreaterThanOrEqual(3);
  });

  it.each(tracks)('$id stays in its key', (track) => {
    const scale = new Set(words(track.score.scale).map(pitchClass));
    for (const { note } of pitched(track)) expect(scale, `${LAYERS[note.layer]} ${note.pitch}`).toContain(note.pitch % 12);
  });

  it.each(tracks)('$id has no minor seconds or ninths between notes that sound together, with every layer on', (track) => {
    const notes = pitched(track);
    const clashes: string[] = [];
    notes.forEach((a, i) => {
      for (let j = i + 1; j < notes.length && notes[j]!.from < a.to; j++) {
        const b = notes[j]!;
        const apart = Math.abs(a.note.pitch - b.note.pitch);
        if (apart === 1 || apart === 13) clashes.push(`bar ${Math.floor(b.from / BAR)}: ${LAYERS[a.note.layer]} ${a.note.pitch}, ${LAYERS[b.note.layer]} ${b.note.pitch}`);
      }
    });
    expect(clashes).toEqual([]);
  });

  it.each(tracks)('$id rests its melody on notes of the chord, at the start and middle of a bar', (track) => {
    const bars = barsOf(track);
    let melodies = 0;
    track.notes.forEach((notes, step) => {
      for (const note of notes) {
        if (LAYERS[note.layer] !== 'melody') continue;
        melodies++;
        if (step % 8 !== 0) continue;
        const { chord, name } = bars[Math.floor(step / BAR)]!;
        const fine = [...words(chord.pad).map(midi), midi(chord.bass)].map((p) => p % 12).concat(chord.colour ? words(chord.colour).map(pitchClass) : []);
        expect(fine, `bar ${Math.floor(step / BAR)}, ${name}`).toContain(note.pitch % 12);
      }
    });
    expect(melodies).toBeGreaterThan(80);
  });

  it('never needs more voices than there are, not even two at once in a crossfade', () => {
    const most = tracks.map((track) => {
      const spans = track.notes.flatMap((notes, step) => notes.map((note) => {
        const layer = LAYERS[note.layer]!;
        const release = layer === 'drums' || layer === 'beat' ? 0.3 : track.score.sounds[layer].release;
        return [step * track.step, (step + note.steps) * track.step + release] as const;
      }));
      return Math.max(...spans.map(([start]) => spans.filter(([from, to]) => from < start + AHEAD + 0.1 && to > start).length));
    }).sort((a, b) => b - a);
    expect(most[0]! + most[1]!).toBeLessThanOrEqual(VOICES);
  });
});
