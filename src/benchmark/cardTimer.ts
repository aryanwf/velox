/** The graphics card's own timers, per frame and per pass. */
import type { PassTimer } from '../core/types';
import type { CardTimes } from './report';
import { spread } from './stats';

/** The two numbers of EXT_disjoint_timer_query_webgl2. */
export interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

export type TimerContext = Pick<
  WebGL2RenderingContext,
  'createQuery' | 'beginQuery' | 'endQuery' | 'deleteQuery' | 'getQueryParameter' | 'getParameter' | 'QUERY_RESULT' | 'QUERY_RESULT_AVAILABLE'
>;

interface Slot {
  readonly query: WebGLQuery;
  pass: string;
  frame: number;
}

interface Frame {
  /** Results still to come. */
  open: number;
  spoiled: boolean;
  readonly passes: Map<string, number>;
}

/**
 * Only one TIME_ELAPSED query can run at a time, so a pass inside another one ends the outer query and starts it again
 * afterwards: every pass gets its own time alone. Query objects are used again, not made anew for every frame.
 */
export class CardTimer implements PassTimer {
  private readonly stack = ['other'];
  private readonly free: Slot[] = [];
  /** In the order they were asked for, which is the order in which results arrive. */
  private readonly pending: Slot[] = [];
  private readonly frames: Frame[] = [];
  private running: Slot | null = null;
  /** The frame being timed, or -1. */
  private frame = -1;

  constructor(private readonly gl: TimerContext, private readonly ext: TimerExtension) {
    // Forgets what happened before.
    gl.getParameter(ext.GPU_DISJOINT_EXT);
  }

  get waiting(): number {
    return this.pending.length;
  }

  begin(): void {
    this.stack.length = 1;
    this.frame = this.frames.push({ open: 0, spoiled: false, passes: new Map() }) - 1;
    this.open();
  }

  end(): void {
    this.close();
    this.frame = -1;
  }

  push(name: string): void {
    this.close();
    this.stack.push(name);
    this.open();
  }

  pop(): void {
    this.close();
    this.stack.pop();
    this.open();
  }

  collect(): void {
    const { gl } = this;
    let ready = 0;
    while (ready < this.pending.length && gl.getQueryParameter(this.pending[ready]!.query, gl.QUERY_RESULT_AVAILABLE)) ready++;
    // Asked after the results: something such as a change of clock speed has made all that are under way worthless.
    if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      for (const slot of this.pending) this.frames[slot.frame]!.spoiled = true;
      if (this.running) this.frames[this.running.frame]!.spoiled = true;
      ready = this.pending.length;
    }
    for (let i = 0; i < ready; i++) {
      const slot = this.pending[i]!;
      const frame = this.frames[slot.frame]!;
      if (!frame.spoiled) {
        const time = (gl.getQueryParameter(slot.query, gl.QUERY_RESULT) as number) / 1e6;
        frame.passes.set(slot.pass, (frame.passes.get(slot.pass) ?? 0) + time);
      }
      frame.open--;
      this.free.push(slot);
    }
    this.pending.splice(0, ready);
  }

  /** Milliseconds of each frame with a complete and trustworthy result. */
  totals(): number[] {
    return this.whole().map((frame) => [...frame.passes.values()].reduce((a, b) => a + b, 0));
  }

  result(): CardTimes {
    const whole = this.whole();
    const totals = this.totals();
    const passes: Record<string, number> = {};
    for (const frame of whole) for (const [pass, time] of frame.passes) passes[pass] = (passes[pass] ?? 0) + time / whole.length;
    return { ...spread(totals), frames: whole.length, passes };
  }

  dispose(): void {
    this.end();
    for (const { query } of [...this.free, ...this.pending]) this.gl.deleteQuery(query);
    this.free.length = this.pending.length = 0;
  }

  private whole(): Frame[] {
    return this.frames.filter((frame) => !frame.spoiled && frame.open === 0 && frame.passes.size > 0);
  }

  private open(): void {
    if (this.frame < 0) return;
    let slot = this.free.pop();
    if (!slot) slot = { query: this.gl.createQuery()!, pass: '', frame: 0 };
    slot.pass = this.stack.at(-1)!;
    slot.frame = this.frame;
    this.frames[this.frame]!.open++;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, slot.query);
    this.running = slot;
  }

  private close(): void {
    if (!this.running) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.running);
    this.running = null;
  }
}
