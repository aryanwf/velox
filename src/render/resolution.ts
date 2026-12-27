/** Shares of the full resolution. Few and fixed, because each change allocates all render targets again. */
export const RESOLUTION_STEPS = [1, 0.87, 0.75, 0.65, 0.56] as const;
const LOWEST = RESOLUTION_STEPS.length - 1;

/** Frames per judgement; for slow frames three seconds are enough, as long as there are a few of them. */
const WINDOW = 45;
const LONG_WINDOW = 3000;
const FEW = 12;
/**
 * Milliseconds per frame. The aim is a steady 60 fps on any screen: 16.7, and screens are never exact. Faster screens
 * get what the card gives at full size, so long as that is 60.
 */
const TOO_SLOW = 17.6;
const FAST_ENOUGH = 17.2;
/** One frame longer than this is a hitch. Several in a row are how fast this machine is. */
const HITCH = 100;
const HITCHES = 3;
/** Nothing was running at all, for instance in a hidden tab. */
const STOPPED = 2000;
/** Frames left out after a change, while pictures of the old size are still on their way. */
const SETTLE = 2;
/** Seconds of smooth driving before a sharper picture is tried, four times as long each time that fails. */
const PATIENCE = 6;
const MAX_PATIENCE = 192;
/** A drop within this many seconds of a raise means the raise was a mistake. */
const REGRET = 4;
/** A raise that has held this long was right, and the next one needs no more patience than the first. */
const PROVEN = 30;
/** Seconds before lowering is tried again where it did not reach 60 fps, four times as long after each attempt. */
const WAIT = 60;
const MAX_WAIT = 480;
/** Unless frames have since become this much slower. */
const WORSE = 1.25;
/** Lower steps have to save this share of the frame time, or the card is not what takes the time. */
const HELPS = 0.9;
/** Frame times this close count as the same. */
const SAME = 1.05;

/**
 * Lowers the resolution when frames take too long, and raises it again with care. With vsync a frame time moves in steps
 * of the screen's refresh, so one step down may show nothing: it goes on to the lowest before it judges, and then keeps
 * the sharpest step that is as fast as any. A fast frame looks the same as one that just made it, so the only way to find
 * out whether a sharper picture is possible is to try.
 */
export class ResolutionGovernor {
  private readonly times = new Float64Array(WINDOW);
  private count = 0;
  private total = 0;
  private long = 0;
  private settle = 0;
  private index = 0;
  private smooth = 0;
  private patience = PATIENCE;
  private sinceRaise = Number.POSITIVE_INFINITY;
  /** Where the search for a faster step began, or -1 when there is none. */
  private from = -1;
  /** Typical frame time of each step in the last search. */
  private readonly cost = new Float64Array(RESOLUTION_STEPS.length);
  /** Where to return to if the sharper picture on trial is slower than `limit`, or -1 without a trial. */
  private back = -1;
  private limit = 0;
  private wait = 0;
  private nextWait = WAIT;
  /** The slowest frame time that was left as it is. */
  private accepted = 0;

  get scale(): number {
    return RESOLUTION_STEPS[this.index]!;
  }

  /** Forgets the frames gathered so far, for a pause or anything else that is not the running game. */
  interrupt(): void {
    this.count = this.total = this.long = 0;
  }

  /** Feed the time between two frames in milliseconds. Returns true when `scale` has changed. */
  frame(ms: number): boolean {
    if (ms <= 0 || ms > STOPPED) {
      this.interrupt();
      return false;
    }
    this.long = ms > HITCH ? this.long + 1 : 0;
    if (this.long > 0 && this.long < HITCHES) return false;
    if (this.settle > 0) {
      this.settle--;
      return false;
    }
    const seconds = ms / 1000;
    this.sinceRaise += seconds;
    this.wait = Math.max(0, this.wait - seconds);
    this.times[this.count++] = ms;
    this.total += ms;
    if (this.count < WINDOW && (this.total < LONG_WINDOW || this.count < FEW)) return false;

    // The mean without the slowest tenth: hitches drop out, while refreshes that are missed now and then still count.
    this.times.fill(Number.POSITIVE_INFINITY, this.count);
    this.times.sort();
    const kept = this.count - Math.floor(this.count / 10);
    let sum = 0;
    for (let i = 0; i < kept; i++) sum += this.times[i]!;
    const spent = this.total / 1000;
    this.count = this.total = 0;

    const before = this.index;
    this.judge(sum / kept, spent);
    if (this.index === before) return false;
    this.settle = SETTLE;
    return true;
  }

  private judge(typical: number, spent: number): void {
    if (this.back >= 0) {
      const back = this.back;
      this.back = -1;
      if (typical <= this.limit) {
        // Sharper for nothing: on to the next step, as long as that holds.
        if (this.limit !== TOO_SLOW && this.index > 0) this.try(this.index - 1, this.limit);
        return;
      }
      if (this.limit === TOO_SLOW) {
        this.patience = Math.min(MAX_PATIENCE, this.patience * 4);
        this.sinceRaise = Number.POSITIVE_INFINITY;
      }
      this.index = back;
      return;
    }

    if (this.from >= 0) {
      this.cost[this.index] = typical;
      if (typical <= TOO_SLOW) {
        this.from = -1;
        this.wait = this.accepted = 0;
      } else if (this.index < LOWEST) this.index++;
      else this.conclude();
      return;
    }

    if (typical > TOO_SLOW) {
      this.smooth = 0;
      if (this.wait > 0 && typical <= this.accepted * WORSE) return;
      if (this.sinceRaise < REGRET) this.patience = Math.min(MAX_PATIENCE, this.patience * 4);
      this.sinceRaise = Number.POSITIVE_INFINITY;
      this.accepted = Math.max(this.accepted, typical);
      if (this.index < LOWEST) {
        this.from = this.index;
        this.cost[this.index] = typical;
        this.index++;
      } else {
        // Nothing lower to try. A sharper picture may cost nothing by now.
        this.delay();
        this.try(this.index - 1, typical * SAME);
      }
      return;
    }

    if (this.sinceRaise > PROVEN && this.sinceRaise < Number.POSITIVE_INFINITY) this.patience = PATIENCE;
    this.smooth = typical < FAST_ENOUGH ? this.smooth + spent : 0;
    if (this.smooth < this.patience || this.index === 0) return;
    this.smooth = 0;
    this.sinceRaise = 0;
    this.try(this.index - 1, TOO_SLOW);
  }

  /** At the lowest step and still too slow: settles on what the search has shown. */
  private conclude(): void {
    const from = this.from;
    this.from = -1;
    this.delay();
    let best = Number.POSITIVE_INFINITY;
    for (let i = from + 1; i <= LOWEST; i++) best = Math.min(best, this.cost[i]!);
    const start = this.cost[from]!;
    if (best > start * HELPS) {
      // The processor is the limit: a blurry picture would gain nothing. Back to the start, and sharper still if it is free.
      this.index = from;
      if (from > 0) this.try(from - 1, start * SAME);
      return;
    }
    let keep = from;
    while (this.cost[keep]! > best * SAME) keep++;
    this.index = keep;
    this.accepted = Math.max(this.accepted, this.cost[keep]!);
  }

  private try(index: number, limit: number): void {
    this.back = this.index;
    this.limit = limit;
    this.index = index;
  }

  private delay(): void {
    this.wait = this.nextWait;
    this.nextWait = Math.min(MAX_WAIT, this.nextWait * 4);
  }
}
