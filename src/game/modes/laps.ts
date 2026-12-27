import type { Track } from '../../core/track';

/** Faster than any car here goes, m/s. For telling impossible times. */
export const TOP_PACE = 115;

/**
 * Takes the checkpoints of a circuit strictly in order, each of them once, so reversing over the line and driving on
 * is not a lap. The last checkpoint of a track is the line itself.
 */
export class LapCounter {
  /** `passed` counts the marks since the start, the line at 0 included. */
  constructor(
    private readonly track: Track,
    public passed = 0,
  ) {}

  /** Full laps driven. */
  get laps(): number {
    return Math.max(0, Math.floor((this.passed - 1) / this.track.checkpoints.length));
  }

  /** True once the start line has been crossed. */
  get started(): boolean {
    return this.passed > 0;
  }

  /** Call every step with the distance since the start. Returns the checkpoint just passed, 0 for the line, or null. */
  pass(s: number): number | null {
    const { checkpoints, length } = this.track;
    const number = this.passed % checkpoints.length;
    const lap = Math.floor(this.passed / checkpoints.length);
    if (s < lap * length + (number === 0 ? 0 : checkpoints[number - 1]!)) return null;
    this.passed++;
    return number;
  }
}
