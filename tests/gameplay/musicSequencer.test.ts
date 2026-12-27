import { describe, expect, it } from 'vitest';
import type { MusicTrackId } from '../../src/core/music';
import { BAR, LAYERS, type Note } from '../../src/game/audio/score';
import { AHEAD, Sequencer, type Position } from '../../src/game/audio/sequencer';
import { TRACKS } from '../../src/game/audio/tracks';

const ALL = LAYERS.map(() => 1);
const only = (...names: string[]) => LAYERS.map((layer) => (names.includes(layer) ? 1 : 0));

interface Played {
  readonly deck: number;
  readonly note: Note;
  readonly at: number;
  /** The time of the call that scheduled it. */
  readonly when: number;
}

/** A sequencer on a band that only writes down what it is told, and a clock. */
function setup(resume: Position | null = null) {
  const played: Played[] = [];
  const decks: { id: MusicTrackId; closed: boolean; closedAt: number; fades: { level: number; at: number; seconds: number }[]; ramps: { layer: string; level: number; at: number }[] }[] = [];
  const sequencer = new Sequencer({
    deck(track) {
      const deck = { id: track.id, closed: false, closedAt: 0, fades: [] as { level: number; at: number; seconds: number }[], ramps: [] as { layer: string; level: number; at: number }[] };
      const index = decks.push(deck) - 1;
      return {
        play: (note, at) => played.push({ deck: index, note, at, when: clock.time }),
        layer: (i, level, at) => deck.ramps.push({ layer: LAYERS[i]!, level, at }),
        fade: (level, at, seconds) => deck.fades.push({ level, at, seconds }),
        close: () => {
          deck.closed = true;
          deck.closedAt = clock.time;
        },
      };
    },
  }, TRACKS, resume);
  const clock = {
    time: 0,
    want: 'sodium-rain' as MusicTrackId,
    levels: ALL as readonly number[],
    silent: false,
    next: 'sodium-rain' as MusicTrackId,
    frame(dt = 1 / 60) {
      this.time += dt;
      sequencer.update(this.time, this.want, this.levels, this.silent, () => (this.want = this.next));
    },
    run(seconds: number, dt = 1 / 60) {
      for (const end = this.time + seconds; this.time < end - 1e-9; ) this.frame(dt);
    },
  };
  return { sequencer, played, decks, clock };
}

const track = TRACKS['sodium-rain'];
const bar = BAR * track.step;
const key = ({ note, at }: Played) => `${at.toFixed(4)} ${note.layer} ${note.pitch} ${note.drum}`;
/** Where a time lies on the grid of a deck that started at `origin`, in steps. */
const stepOf = (at: number, origin: number, seconds = track.step) => (at - origin) / seconds;

describe('the sequencer', () => {
  it('joins the last bar to the first without a gap or a note twice', () => {
    const { played, clock } = setup();
    const length = track.length * track.step;
    clock.run(length + 2 * bar);
    const origin = played[0]!.at;
    const expected: string[] = [];
    for (let step = 0; step < track.length + BAR; step++) {
      for (const note of track.notes[step % track.length]!) expected.push(key({ deck: 0, note, at: origin + step * track.step, when: 0 }));
    }
    const got = played.filter((p) => p.at < origin + (track.length + BAR) * track.step - 1e-6).map(key);
    expect(got.sort()).toEqual(expected.sort());
  });

  it('misses and doubles nothing when a layer comes in during the last second before the loop', () => {
    const { played, decks, clock } = setup();
    clock.levels = only('pad');
    clock.run(1);
    const origin = played[0]!.at;
    const end = origin + track.length * track.step;
    const keys = LAYERS.indexOf('keys');
    clock.run(end - 0.7 - clock.time);
    for (const levels of [only('pad', 'keys'), only('pad'), only('pad', 'keys')]) {
      clock.levels = levels;
      clock.frame();
    }
    clock.run(3);
    const from = decks[0]!.ramps.find((r) => r.layer === 'keys' && r.level === 1)!.at;
    expect(from).toBeLessThan(end);
    const expected: string[] = [];
    for (let step = Math.round(stepOf(from, origin)); step < track.length + BAR; step++) {
      for (const note of track.notes[step % track.length]!) if (note.layer === keys) expected.push(key({ deck: 0, note, at: origin + step * track.step, when: 0 }));
    }
    const got = played.filter((p) => p.note.layer === keys && p.at < origin + (track.length + BAR) * track.step - 1e-6).map(key);
    expect(got.sort()).toEqual(expected.sort());
  });

  it('keeps ahead through frames of most of a second, and schedules every note once', () => {
    const steady = setup();
    steady.clock.run(30);
    const slow = setup();
    for (let i = 0; slow.clock.time < 30; i++) slow.clock.frame([0.02, 0.9, 0.5, 0.016, 0.8][i % 5]!);
    for (const p of slow.played) expect(p.at).toBeGreaterThanOrEqual(p.when);
    const origin = steady.played[0]!.at;
    const shift = slow.played[0]!.at - origin;
    const until = origin + 29;
    expect(slow.played.filter((p) => p.at - shift < until).map((p) => key({ ...p, at: p.at - shift }))).toEqual(steady.played.filter((p) => p.at < until).map(key));
    // Always this far ahead of the clock.
    expect(Math.max(...slow.played.map((p) => p.at))).toBeGreaterThan(slow.clock.time + AHEAD - 4 * track.step);
  });

  it('goes on along the grid after a gap, without playing what was missed', () => {
    const { played, clock } = setup();
    clock.run(5);
    const origin = played[0]!.at;
    const before = played.length;
    clock.time += 40;
    clock.frame();
    const after = played.slice(before);
    for (const p of after) {
      expect(p.at).toBeGreaterThanOrEqual(clock.time);
      expect(p.at).toBeLessThan(clock.time + AHEAD);
      const step = stepOf(p.at, origin);
      expect(Math.abs(step - Math.round(step))).toBeLessThan(1e-6);
    }
    expect(after.length).toBeGreaterThan(0);
  });

  it('brings layers in on a beat, with their notes from that beat, and takes them out on a beat', () => {
    const { played, decks, clock } = setup();
    clock.levels = only('pad');
    clock.run(2 * bar + 0.3);
    const origin = played[0]!.at;
    const asked = clock.time;
    clock.levels = only('pad', 'keys');
    clock.run(3);
    const ramp = decks[0]!.ramps.filter((r) => r.layer === 'keys').at(-1)!;
    expect(ramp.level).toBe(1);
    expect(stepOf(ramp.at, origin) % 4).toBeCloseTo(0, 6);
    expect(ramp.at - asked).toBeLessThan(4 * track.step + 0.1);
    const keys = played.filter((p) => LAYERS[p.note.layer] === 'keys');
    expect(Math.min(...keys.map((p) => p.at))).toBeCloseTo(ramp.at, 6);
    clock.levels = only('pad');
    clock.run(3 * bar);
    const out = decks[0]!.ramps.filter((r) => r.layer === 'keys').at(-1)!;
    expect(out.level).toBe(0);
    expect(stepOf(out.at, origin) % 4).toBeCloseTo(0, 6);
    // Notes carry on while it fades, and then stop.
    const last = Math.max(...played.filter((p) => LAYERS[p.note.layer] === 'keys').map((p) => p.at));
    expect(last).toBeGreaterThan(out.at);
    expect(last).toBeLessThan(out.at + bar + AHEAD);
  });

  it('plays nothing twice when a layer flickers', () => {
    const { played, clock } = setup();
    for (let i = 0; i < 1200; i++) {
      clock.levels = i % 50 < 25 ? ALL : only('pad', 'bass');
      clock.frame(1 / 40);
    }
    expect(new Set(played.map(key)).size).toBe(played.length);
  });

  it('crosses over to another track from a beat, and frees the old one', () => {
    const { played, decks, clock } = setup();
    clock.run(6.2);
    const origin = played[0]!.at;
    clock.want = 'searchlight';
    clock.run(0.1);
    const fade = decks[0]!.fades.at(-1)!;
    expect(fade.level).toBe(0);
    expect(stepOf(fade.at, origin) % 4).toBeCloseTo(0, 6);
    expect(decks[1]!.id).toBe('searchlight');
    expect(decks[1]!.fades[0]).toMatchObject({ level: 1, at: fade.at });
    expect(Math.min(...played.filter((p) => p.deck === 1).map((p) => p.at))).toBeCloseTo(fade.at, 6);
    clock.run(10);
    // The old one played on while it faded, and no longer.
    const old = Math.max(...played.filter((p) => p.deck === 0).map((p) => p.at));
    expect(old).toBeGreaterThan(fade.at);
    expect(old).toBeLessThan(fade.at + bar + AHEAD);
    expect(decks[0]!.closed).toBe(true);
    expect(decks[1]!.closed).toBe(false);
  });

  it('does not pile up tracks when one skips after another', () => {
    const { decks, clock } = setup();
    const ids: MusicTrackId[] = ['searchlight', 'hoarfrost', 'warm-bay', 'fourth-lane'];
    for (let i = 0; i < 20; i++) {
      clock.want = ids[i % ids.length]!;
      clock.run(0.2);
    }
    expect(decks.filter((d) => !d.closed).length).toBeLessThanOrEqual(3);
  });

  it('fades a track out quickly before freeing it, when skips come faster than the fades', () => {
    const { decks, clock } = setup();
    clock.run(3);
    const ids: MusicTrackId[] = ['searchlight', 'hoarfrost', 'warm-bay', 'fourth-lane'];
    for (let i = 0; i < 3; i++) {
      clock.want = ids[i]!;
      clock.run(0.2);
    }
    const cut = decks[0]!.fades.at(-1)!;
    expect(cut.level).toBe(0);
    expect(cut.seconds).toBeGreaterThan(0.01);
    expect(cut.seconds).toBeLessThan(0.1);
    expect(decks[0]!.closedAt - cut.at).toBeGreaterThan(cut.seconds);
    // A skip in every frame still leaves only a few.
    for (let i = 0; i < 100; i++) {
      clock.want = ids[i % ids.length]!;
      clock.frame();
      expect(decks.filter((d) => !d.closed).length).toBeLessThanOrEqual(7);
    }
    // And while the clock stands.
    for (let i = 0; i < 100; i++) {
      clock.want = ids[i % ids.length]!;
      clock.frame(0);
    }
    expect(decks.filter((d) => !d.closed).length).toBeLessThanOrEqual(7);
  });

  it('asks for another track at the end, and starts it where the old one stops', () => {
    const { played, clock } = setup();
    clock.next = 'hoarfrost';
    clock.run(track.length * track.step + 3);
    const origin = played[0]!.at;
    const end = origin + track.length * track.step;
    expect(Math.max(...played.filter((p) => p.deck === 0).map((p) => p.at))).toBeLessThan(end - 1e-6);
    expect(Math.min(...played.filter((p) => p.deck === 1).map((p) => p.at))).toBeCloseTo(end, 6);
  });

  it('schedules nothing while silent, and comes back in time', () => {
    const { played, clock } = setup();
    clock.run(2);
    const origin = played[0]!.at;
    clock.silent = true;
    const before = played.length;
    clock.run(20);
    expect(played.length).toBe(before);
    clock.silent = false;
    clock.run(1);
    expect(played[before]!.at).toBeGreaterThanOrEqual(played[before]!.when);
    const step = stepOf(played[before]!.at, origin);
    expect(Math.abs(step - Math.round(step))).toBeLessThan(1e-6);
  });

  it('takes up where an earlier sound device left off, at the start of the bar', () => {
    const first = setup();
    first.clock.run(9.5 * bar);
    const position = first.sequencer.position!;
    expect(position.track).toBe('sodium-rain');
    expect(Math.floor(position.step / BAR)).toBe(9);
    const second = setup(position);
    second.clock.run(0.5);
    const notes = track.notes[9 * BAR]!;
    expect(second.played.slice(0, notes.length).map((p) => p.note)).toEqual(notes);
  });
});
