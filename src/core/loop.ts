import { SIM_DT } from './config';

/** Longest real time simulated in one frame; a slower machine gets slow motion, not a death spiral. */
const MAX_FRAME = 0.1;

/** Fixed-step clock. Counts whole steps so time is exact and independent of frame rate. */
export class FixedClock {
  private steps = 0;
  private accumulator = 0;

  constructor(private readonly step: (dt: number) => void) {}

  get time(): number {
    return this.steps * SIM_DT;
  }

  get alpha(): number {
    return this.accumulator / SIM_DT;
  }

  advance(realSeconds: number): void {
    this.accumulator += Math.min(MAX_FRAME, Math.max(0, realSeconds));
    while (this.accumulator >= SIM_DT) {
      this.accumulator -= SIM_DT;
      this.tick();
    }
  }

  /** Steps forward to `t`. Going back needs a reset first. */
  stepTo(t: number): void {
    const target = Math.round(t / SIM_DT);
    if (target < this.steps) throw new Error(`stepTo(${t}): already at ${this.time}`);
    while (this.steps < target) this.tick();
    this.accumulator = 0;
  }

  reset(): void {
    this.steps = 0;
    this.accumulator = 0;
  }

  private tick(): void {
    this.step(SIM_DT);
    this.steps++;
  }
}
