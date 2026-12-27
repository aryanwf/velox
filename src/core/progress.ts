/** Real loading progress, shown by the loading screen: files that arrived first, then the work that follows. */

/** Files fill the bar up to here. How many there will be is not known, so each one takes a part of what is left. */
const FILES_SHARE = 0.4;
const PER_FILE = 0.05;
/** On the first start the driver builds the shaders, which takes longest. */
const SHADERS_FROM = 0.55;
const SHADERS_TO = 0.97;
/** Milliseconds after which they are plainly being built and not just read back from the browser's memory. */
const FIRST_TIME_AFTER = 1500;

type Listener = (share: number, label: string) => void;

class LoadProgress {
  private listener: Listener | null = null;
  private files = 0;
  private observer: PerformanceObserver | null = null;

  listen(listener: Listener): void {
    this.listener = listener;
    this.observer = new PerformanceObserver((list) => {
      for (let i = list.getEntries().length; i > 0; i--) this.files += (FILES_SHARE - this.files) * PER_FILE;
      this.listener?.(this.files, 'Loading the road');
    });
    this.observer.observe({ type: 'resource', buffered: true });
  }

  /** `share` returns how much of the shaders is ready, 0..1. Resolves when all are. */
  async shaders(share: () => number): Promise<void> {
    if (!this.listener) return;
    const start = performance.now();
    for (let ready = share(); ready < 1; ready = share()) {
      const text = performance.now() - start < FIRST_TIME_AFTER ? 'Preparing graphics' : 'Preparing graphics for the first time. Later starts are faster.';
      this.listener(SHADERS_FROM + (SHADERS_TO - SHADERS_FROM) * ready, text);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  /** Announces work that blocks the page, and lets the screen show it first. */
  async step(label: string, share: number): Promise<void> {
    if (!this.listener) return;
    // The files are there; later ones, such as sounds, are no progress.
    this.observer?.disconnect();
    this.listener(share, label);
    // A page in the background gets no animation frames, but should go on loading.
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      setTimeout(resolve, 100);
    });
  }
}

export const loading = new LoadProgress();
