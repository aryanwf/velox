import type { MusicTrackId } from '../../core/music';
import { BAR, LAYERS, type Note, type Track } from './score';

/**
 * Puts the notes of a track on the audio clock, a little ahead of time. Layers come and go on a beat, and one track
 * makes way for the next with a crossfade that starts on a beat. Knows nothing of Web Audio.
 */

/** Seconds of notes prepared ahead, longer than a very slow frame. */
export const AHEAD = 1;
/** Seconds that a change needs before it can be heard. */
const SOON = 0.08;
/** Seconds after its last note before a track that has left is freed, for its echoes to die. */
const TAIL = 4;
/** Tracks that may fade out at once; a player who skips again and again has the oldest cut short. */
const LEAVING = 2;
/** Seconds of the fade that cuts one short without a click, and until it is freed. */
const CUT = 0.04;
const CUT_FREE = 0.1;
/** Never more than this, even if the clock stands still. */
const MOST_LEAVING = 6;
const BEAT = 4;

/** One track being played: a volume of its own for the whole of it and for each layer. */
export interface Deck {
  play(note: Note, at: number, seconds: number): void;
  /** Ramps the volume of a layer (index into LAYERS) from the time `at`. */
  layer(index: number, level: number, at: number, seconds: number): void;
  /** The same for the whole track. */
  fade(level: number, at: number, seconds: number): void;
  close(): void;
}

export interface Band {
  /** Silent in every layer and as a whole until told otherwise. */
  deck(track: Track): Deck;
}

export interface Position {
  readonly track: MusicTrackId;
  readonly step: number;
}

interface Playing {
  readonly track: Track;
  readonly deck: Deck;
  /** Time of step 0. */
  origin: number;
  /** The first step not yet scheduled. */
  next: number;
  readonly levels: number[];
  /** Per layer: notes are scheduled for the steps before this one. */
  readonly until: number[];
  /** No notes from this time on. */
  end: number;
  /** When a track that was cut short is freed; the others stay until their echoes have died. */
  cut: number;
}

export class Sequencer {
  private current: Playing | null = null;
  private readonly leaving: Playing[] = [];
  private time = 0;

  constructor(
    private readonly band: Band,
    private readonly tracks: Readonly<Record<MusicTrackId, Track>>,
    /** Where an earlier sequencer was, on a sound device that is gone. */
    private readonly resume: Position | null = null,
  ) {}

  /** Null before the first call of `update`. */
  get position(): Position | null {
    const { current } = this;
    if (!current) return this.resume;
    const step = Math.floor((this.time - current.origin) / current.track.step);
    const { length } = current.track;
    return { track: current.track.id, step: ((step % length) + length) % length };
  }

  /**
   * Call every frame with the time of the audio clock, the track that should play and the volume of each layer.
   * `silent` schedules nothing. `played` is asked when a track has reached its end, for the one to go on with.
   */
  update(time: number, want: MusicTrackId, levels: readonly number[], silent: boolean, played: () => MusicTrackId): void {
    this.time = time;
    if (!this.current) {
      const { resume } = this;
      // From the start of the bar it had reached.
      const step = resume?.track === want ? resume.step - (resume.step % BAR) : 0;
      this.current = this.open(want, time + SOON, step, levels, BAR);
    } else if (want !== this.current.track.id) {
      this.change(want, this.beat(this.current, time + SOON).at, levels);
    } else this.mix(this.current, levels, time);
    if (!silent) this.schedule(this.current!, time, played);
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const old = this.leaving[i]!;
      if (!silent) this.fill(old, time, Math.min(time + AHEAD, old.end));
      if (time > Math.min(old.cut, old.end + TAIL)) {
        old.deck.close();
        this.leaving.splice(i, 1);
      }
    }
  }

  private timeOf({ track, origin }: Playing, step: number): number {
    return origin + step * track.step + (step & 1 ? (track.score.swing ?? 0) * track.step : 0);
  }

  /** The first beat at or after a time. */
  private beat(playing: Playing, from: number): { step: number; at: number } {
    const step = Math.ceil((from - playing.origin) / (playing.track.step * BEAT) - 1e-9) * BEAT;
    return { step, at: this.timeOf(playing, step) };
  }

  private open(id: MusicTrackId, at: number, step: number, levels: readonly number[], fadeSteps: number): Playing {
    const track = this.tracks[id];
    const deck = this.band.deck(track);
    deck.fade(1, at, fadeSteps * track.step);
    levels.forEach((level, i) => deck.layer(i, level, at, 0));
    return {
      track, deck, origin: at - step * track.step, next: step, end: Infinity, cut: Infinity,
      levels: [...levels], until: levels.map((level) => (level > 0 ? Infinity : 0)),
    };
  }

  /** The old track fades over a bar and plays on meanwhile, unless it has `played` to its end. */
  private change(id: MusicTrackId, at: number, levels: readonly number[], played = false): void {
    const old = this.current!;
    const seconds = BAR * old.track.step;
    old.deck.fade(0, at, seconds);
    old.end = played ? at : at + seconds;
    this.leaving.push(old);
    this.crowd();
    this.current = this.open(id, at, 0, levels, BEAT);
  }

  private crowd(): void {
    for (const old of this.leaving.filter((p) => p.cut === Infinity).slice(0, -LEAVING)) {
      // A moment ahead: the clock has moved on by the time this takes effect.
      old.deck.fade(0, this.time + 0.01, CUT);
      old.end = Math.min(old.end, this.time);
      old.cut = this.time + CUT_FREE;
    }
    while (this.leaving.length > MOST_LEAVING) this.leaving.shift()!.deck.close();
  }

  /** Follows a change of the wanted layers, on the next beat. */
  private mix(playing: Playing, levels: readonly number[], time: number): void {
    let beat: { step: number; at: number } | null = null;
    for (let i = 0; i < LAYERS.length; i++) {
      const level = levels[i]!;
      const was = playing.levels[i]!;
      if (level === was) continue;
      beat ??= this.beat(playing, time + SOON);
      // In on a beat, out over a bar.
      playing.deck.layer(i, level, beat.at, (level > was ? BEAT : BAR) * playing.track.step);
      playing.levels[i] = level;
      if (level === 0) playing.until[i] = Math.max(beat.step + BAR, playing.next);
      else if (was === 0) {
        // The beats already scheduled lack this layer: add it to them.
        for (let step = Math.max(beat.step, playing.until[i]!); step < playing.next; step++) this.emit(playing, step, i);
        playing.until[i] = Infinity;
      }
    }
  }

  private emit(playing: Playing, step: number, only: number | null): void {
    const { track, deck } = playing;
    const notes = track.notes[((step % track.length) + track.length) % track.length]!;
    for (const note of notes) {
      if (only === null ? step >= playing.until[note.layer]! : note.layer !== only) continue;
      deck.play(note, this.timeOf(playing, step), note.steps * track.step);
    }
  }

  /** The notes of the steps up to a time. */
  private fill(playing: Playing, time: number, to: number): void {
    // After a gap, go on where the track would be by now rather than play what was missed.
    if (this.timeOf(playing, playing.next) < time) playing.next = Math.ceil((time + SOON / 2 - playing.origin) / playing.track.step);
    for (; this.timeOf(playing, playing.next) < to; playing.next++) this.emit(playing, playing.next, null);
  }

  private schedule(playing: Playing, time: number, played: () => MusicTrackId): void {
    const { track } = playing;
    const horizon = time + AHEAD;
    for (;;) {
      const end = playing.origin + track.length * track.step;
      this.fill(playing, time, Math.min(horizon, end));
      if (end >= horizon) return;
      const next = played();
      if (next !== track.id) {
        this.change(next, Math.max(end, time + SOON), playing.levels, true);
        this.schedule(this.current!, time, played);
        return;
      }
      // Round again.
      playing.origin = end;
      playing.next = Math.max(0, playing.next - track.length);
      // Below zero is right: the new round starts up to AHEAD early, and a beat before it is a negative step.
      for (let i = 0; i < LAYERS.length; i++) playing.until[i] = playing.until[i]! - track.length;
    }
  }
}
