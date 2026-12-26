/** Real loading progress, shown by the loading screen: files that arrived first, then the work that follows. */

const FILES_SHARE = 0.55;

type Listener = (share: number, label: string) => void;

class LoadProgress {
  private listener: Listener | null = null;
  private expected = 0;
  private arrived = 0;

  listen(listener: Listener): void {
    this.listener = listener;
  }

  /** Counts a download. Start them together, so that the total is known from the beginning. */
  track<T>(download: Promise<T>): Promise<T> {
    this.expected++;
    return download.then((result) => {
      this.arrived++;
      this.listener?.(FILES_SHARE * (this.arrived / this.expected), 'Loading the road');
      return result;
    });
  }

  /** Announces work that blocks the page, and lets the screen show it first. */
  async step(label: string, share: number): Promise<void> {
    if (!this.listener) return;
    this.listener(share, label);
    // A page in the background gets no animation frames, but should go on loading.
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      setTimeout(resolve, 100);
    });
  }
}

export const loading = new LoadProgress();
