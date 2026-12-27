import type { Track } from '../../core/track';
import type { Entrant, Figure, ResultsView, SessionView } from '../../core/ui';
import type { Simulation } from '../simulation';

export type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** How a run ended. */
export interface Outcome {
  title: string;
  /** The goal of the mode was reached. */
  won: boolean;
  place: { now: number; of: number } | null;
  /** The figure that decides the mode; compared with the saved best. */
  headline: Figure;
  /** False when the headline must not become a record, for example after giving up. */
  counts: boolean;
  /** Figures of this mode; the ones that every run has are added by the session. */
  figures: Figure[];
  standings?: ResultsView['standings'];
}

/** What a mode gets to know when it starts. */
export interface Start {
  readonly track: Track;
  readonly seed: number;
  /** 0..1, how good the opposition is. */
  readonly level: number;
}

/** What a mode has to remember so that the player can go back in time. */
export interface Memory {
  /** A copy of the mode's own state. */
  save(): unknown;
  load(memory: unknown): void;
}

/** One game mode or event. It sets up the road, watches the run and says when it is over. */
export interface Rules {
  readonly best: { readonly label: string; readonly unit: Figure['unit']; readonly better: 'higher' | 'lower' };
  /** Best results in seconds below this are impossible on the track, and dropped from saves. */
  least?(track: Track): number;
  /** Distance of the next finish line, for the arch over the road. */
  readonly finish: number | null;
  /** Absent when going back in time would be cheating. */
  readonly memory?: Memory;
  start(sim: Simulation, start: Start): void;
  /** Everybody on the grid, before the start. Absent when a mode starts rolling. */
  entrants?(): readonly Entrant[];
  /** The start signal has been asked for. */
  launch?(): void;
  /** After every simulation step. Returns the outcome when the run is over. */
  step(sim: Simulation, dt: number): Outcome | null;
  /** The player ends the run early. */
  stop(sim: Simulation): Outcome;
  /** Fills in what this mode tracks. Everything starts out as null. */
  show(sim: Simulation, view: Mutable<SessionView>): void;
}
