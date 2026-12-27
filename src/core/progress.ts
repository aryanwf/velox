/** Real loading progress, shown by the loading screen: files that arrived first, then the work that follows. */

const FILES_SHARE = 0.55;
/** On a first start, files fill the bar up to here. How many there will be is not known, so each one takes a part of what is left. */
const FIRST_FILES_SHARE = 0.4;
const PER_FILE = 0.05;
/** Then the driver builds the shaders, which takes longest. */
const SHADERS_FROM = 0.55;
const SHADERS_TO = 0.97;
/** Milliseconds after which they are plainly being built and not just read back from the browser's memory. */
const FIRST_TIME_AFTER = 1500;
const STARTS_KEY = 'nsr-starts';

type Listener = (share: number, label: string) => void;

class LoadProgress {
  private listener: Listener | null = null;
  private shown = 0;
  private expected = 0;
  private arrived = 0;
  private files = 0;
  private observer: PerformanceObserver | null = null;
  private remember: (() => void) | null = null;

  listen(listener: Listener): void {
    this.listener = listener;
  }

  /**
   * Whether this build of the game has never got as far as a picture here with the same map and quality, so that the
   * graphics driver has yet to build the shaders. From then on the bar follows every file.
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
    if (places.includes(place)) {
      this.remember = null;
      return false;
    }
    if (this.listener) this.watchFiles();
    return true;
  }

  /** The first picture is there. */
  finished(): void {
    try {
      this.remember?.();
    } catch {
      // See above.
    }
  }

  /** Counts a download. Start them together, so that the total is known from the beginning. */
  track<T>(download: Promise<T>): Promise<T> {
    this.expected++;
    return download.then((result) => {
      this.arrived++;
      if (!this.observer) this.show(FILES_SHARE * (this.arrived / this.expected), 'Loading the road');
      return result;
    });
  }

  /** The bar never goes back: news that comes late, such as another file, is left out. */
  private show(share: number, label: string): void {
    if (share < this.shown) return;
    this.shown = share;
    this.listener?.(share, label);
  }

  private watchFiles(): void {
    this.observer = new PerformanceObserver((list) => {
      for (let i = list.getEntries().length; i > 0; i--) this.files += (FIRST_FILES_SHARE - this.files) * PER_FILE;
      this.show(this.files, 'Loading the road');
    });
    this.observer.observe({ type: 'resource', buffered: true });
  }

  /** `share` returns how much of the shaders is ready, 0..1. Resolves when all are. */
  async shaders(share: () => number): Promise<void> {
    if (!this.listener) return;
    const start = performance.now();
    for (let ready = share(); ready < 1; ready = share()) {
      const text = performance.now() - start < FIRST_TIME_AFTER ? 'Preparing graphics' : 'Preparing graphics for the first time. Later starts are faster.';
      this.show(SHADERS_FROM + (SHADERS_TO - SHADERS_FROM) * ready, text);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  /** Announces work that blocks the page, and lets the screen show it first. */
  async step(label: string, share: number): Promise<void> {
    if (!this.listener) return;
    // The files are there; later ones, such as sounds, are no progress.
    this.observer?.disconnect();
    this.show(share, label);
    // A page in the background gets no animation frames, but should go on loading.
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      setTimeout(resolve, 100);
    });
  }
}

export const loading = new LoadProgress();
