/** What the speaker needs from an AudioContext. */
type Context = Pick<AudioContext, 'state' | 'currentTime' | 'resume' | 'suspend' | 'close' | 'addEventListener'>;

/** Seconds that sound may claim to run while its clock stands. Slow devices need a moment to open. */
const STALLED = 3;
/** Seconds between two attempts with a new device: longer each time, because every one costs a few frames. */
const FIRST_WAIT = 1;
const LONGEST_WAIT = 30;
/** Seconds between two looks whether a silent context wants to play again. */
const LOOK = 0.5;

/**
 * Keeps the sound of the game alive. A device can be missing, busy, or be unplugged; the browser then reports an error
 * and falls silent. A second attempt with the same context often helps, as Chrome then takes the usual device. If it does
 * not, the context is replaced: with the next key or click,
 * as soon as the devices change, and now and then by itself, because a player with a gamepad may never touch a key.
 * The game itself never notices, whatever goes wrong here.
 */
export class Speaker<T extends { readonly context: Context }> {
  current: T | null = null;
  /** Browsers allow sound only after the first key or click. */
  private allowed = false;
  private hidden = false;
  private broken = false;
  /** The present context has had its second chance. */
  private retried = false;
  private clock = 0;
  private standing = 0;
  private healthy = 0;
  private wait = FIRST_WAIT;
  private next = 0;
  private looked = 0;

  /** `now` in seconds. */
  constructor(
    private readonly build: () => T,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {
    this.open();
  }

  /** The player has pressed something. */
  wake(): void {
    this.allowed = true;
    this.revive();
  }

  /** Something was plugged in or out: worth a new attempt at once. */
  devicesChanged(): void {
    this.wait = FIRST_WAIT;
    this.next = 0;
    if (this.allowed) this.revive();
  }

  /** The page went out of sight or came back. */
  show(visible: boolean): void {
    this.hidden = !visible;
    if (!visible) void this.current?.context.suspend().catch(() => {});
    else if (this.allowed) this.revive();
  }

  /** Every frame. Returns what to play on, or null while there is no sound. */
  playing(dt: number): T | null {
    const { current } = this;
    if (!this.allowed || this.hidden) return null;
    if (!current || this.broken || current.context.state !== 'running') {
      this.looked += dt;
      if (this.looked >= LOOK) {
        this.looked = 0;
        this.revive();
      }
    }
    if (!current || current.context.state !== 'running') return null;
    const { currentTime } = current.context;
    if (currentTime !== this.clock) {
      this.clock = currentTime;
      this.standing = 0;
      if (!this.broken && (this.healthy += dt) > STALLED) {
        this.wait = FIRST_WAIT;
        this.retried = false;
      }
    } else if ((this.standing += dt) > STALLED) this.broken = this.retried = true;
    return current;
  }

  private revive(): void {
    if (this.hidden) return;
    if (this.current && this.broken && !this.retried) {
      this.retried = true;
      this.broken = false;
    }
    if (this.current && !this.broken && this.current.context.state !== 'closed') {
      if (this.current.context.state !== 'running') void this.current.context.resume().catch(() => (this.broken = true));
      return;
    }
    const now = this.now();
    if (now < this.next) return;
    this.next = now + this.wait;
    this.wait = Math.min(LONGEST_WAIT, this.wait * 2);
    void this.current?.context.close().catch(() => {});
    this.open();
  }

  private open(): void {
    this.current = null;
    this.broken = this.retried = false;
    this.healthy = 0;
    this.standing = 0;
    this.clock = 0;
    try {
      const made = this.build();
      this.current = made;
      made.context.addEventListener('error', () => {
        if (this.current !== made) return;
        this.broken = true;
        // It has to prove itself again before it gets another second chance.
        this.healthy = 0;
      });
      // Until the first key it stays silent, also in browsers that would let it play.
      const { context } = made;
      void (this.allowed ? context.resume() : context.suspend()).catch(() => {});
    } catch {
      // No sound for now. Tried again with the next key.
      this.broken = true;
    }
  }
}
