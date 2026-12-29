/** Real loading progress, shown by the loading screen: the graphics that arrive, then the work that follows. */

/** On a first visit the download fills the bar up to here. With less to download it takes less, with nothing none. */
const DOWNLOAD_SHARE = 0.5;
/** The graphics driver builds the shaders between these shares of the work after the download. */
const SHADERS_FROM = 0.4;
const SHADERS_TO = 0.9;
/** Milliseconds after which they are plainly being built and not just read back from the browser's memory. */
const FIRST_TIME_AFTER = 1500;
const STARTS_KEY = 'nsr-starts';
/** While something is waited for, the bar comes this much closer to the next step, so often. */
const CREEP = 0.04;
const CREEP_EVERY = 200;
const CHECK_EVERY = 50;
/** A long piece of work lets the screen show something so often, and moves the bar this much closer to the next step. */
const BREATHE_EVERY = 100;
const BREATH = 0.12;

type Listener = (share: number, label: string) => void;

const megabytes = (bytes: number, total: number): string => (bytes / 1e6).toFixed(total < 9.5e6 ? 1 : 0);

class LoadProgress {
  private listener: Listener | null = null;
  private shown = 0;
  private label = '';
  /** The label of the step under way, and where the next one starts. */
  private current = '';
  private ahead = 0;
  private breathed = 0;
  private warning = '';
  /** Where the bar stands when everything has arrived. */
  private from = 0;
  private creeping: ReturnType<typeof setInterval> | undefined;
  private first = false;
  private remember: (() => void) | null = null;

  listen(listener: Listener): void {
    this.listener = listener;
  }

  /**
   * Whether this build of the game has never got as far as a picture here with the same map and quality, so that the
   * graphics driver has yet to build the shaders.
   */
  isFirst(build: string, place: string): boolean {
    this.remember = () => localStorage.setItem(STARTS_KEY, JSON.stringify({ build, places: [...places, place] }));
    let places: string[] = [];
    try {
      const saved = JSON.parse(localStorage.getItem(STARTS_KEY) ?? 'null');
      if (saved?.build === build && Array.isArray(saved.places)) places = saved.places;
    } catch {
      // Without storage every start counts as the first.
    }
    this.first = !places.includes(place);
    if (!this.first) this.remember = null;
    return this.first;
  }

  /** The first picture is there. */
  finished(): void {
    try {
      this.remember?.();
    } catch {
      // See above.
    }
  }

  /** `received` of the `total` bytes that were missing here, out of `everything` the game has. */
  download(received: number, total: number, everything: number): void {
    this.from = (DOWNLOAD_SHARE * total) / everything;
    this.show((DOWNLOAD_SHARE * received) / everything, `Downloading graphics ${megabytes(received, total)} of ${megabytes(total, total)} MB`);
  }

  /** Nothing more will come: the screen keeps what it is told next. */
  stop(): void {
    clearInterval(this.creeping);
    this.listener = null;
  }

  /** Says something without moving the bar. */
  note(label: string): void {
    this.show(this.shown, label);
  }

  /** Adds a sentence to everything said from now on. */
  warn(text: string): void {
    this.warning = text;
  }

  /** The bar never goes back: news that comes late is left out. */
  private show(share: number, label: string): void {
    const next = Math.max(share, this.shown);
    const text = this.warning ? `${label}. ${this.warning}` : label;
    if (next === this.shown && text === this.label) return;
    this.shown = next;
    this.label = text;
    this.listener?.(next, text);
  }

  /** A share of the work after the download as a share of the whole bar. */
  private after(share: number): number {
    return this.from + (1 - this.from) * share;
  }

  /**
   * Announces the next piece of work and lets the screen show it first. With `next` the bar creeps towards that while
   * the work lasts and the page is free.
   */
  async step(label: string, share: number, next = share): Promise<void> {
    if (!this.listener) return;
    clearInterval(this.creeping);
    const text = share < 1 ? `Preparing graphics: ${label}` : label;
    this.show(this.after(share), text);
    this.current = text;
    this.ahead = this.after(next);
    if (next > share) this.creeping = setInterval(() => this.show(this.shown + (this.after(next) - this.shown) * CREEP, text), CREEP_EVERY);
    // A page in the background gets no animation frames, but should go on loading.
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      setTimeout(resolve, 100);
    });
    this.breathed = performance.now();
  }

  /**
   * Called between the parts of a step's work: now and then the bar moves on towards the next step and the screen is let
   * show it. Does nothing in a hidden tab, where there is nothing to show and timers are slow.
   */
  async breathe(): Promise<void> {
    if (!this.listener || document.hidden || performance.now() - this.breathed < BREATHE_EVERY) return;
    this.show(this.shown + Math.max(0, this.ahead - this.shown) * BREATH, this.current);
    await new Promise<void>((resolve) => {
      // The task after an animation frame comes when the frame has been drawn.
      requestAnimationFrame(() => setTimeout(resolve));
      setTimeout(resolve, 100);
    });
    this.breathed = performance.now();
  }

  /** `count` returns how many of the shaders are ready, and of how many. Resolves when all are. */
  async shaders(count: () => readonly [ready: number, of: number]): Promise<void> {
    if (!this.listener) return;
    clearInterval(this.creeping);
    const start = performance.now();
    const at = (ready: number, of: number) => this.after(SHADERS_FROM + (SHADERS_TO - SHADERS_FROM) * (of > 0 ? ready / of : 1));
    let crept = start;
    for (let [ready, of] = count(); ready < of; [ready, of] = count()) {
      const slow = this.first && performance.now() - start >= FIRST_TIME_AFTER;
      let share = at(ready, of);
      if (performance.now() - crept >= CREEP_EVERY) {
        crept = performance.now();
        share = Math.max(share, this.shown + (at(ready + 1, of) - this.shown) * CREEP);
      }
      this.show(share, `Preparing graphics${slow ? ' for the first time, later starts are faster' : ''}: shader ${ready + 1} of ${of}`);
      await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY));
    }
  }
}

export const loading = new LoadProgress();
