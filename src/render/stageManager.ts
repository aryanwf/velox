import type { EventBus } from '../core/events';
import type { UrlParams } from '../core/params';
import type { Stage } from '../core/stages';
import type { StageController } from '../core/types';

const WIPE_SECONDS = 1.4;

/** Current stage plus the wipe: the new stage grows from the left, as in the reel. */
export class StageManager implements StageController {
  private stage: Stage;
  private from: Stage;
  private progress = 1;
  private readonly held: boolean;

  constructor(
    params: UrlParams,
    private readonly bus: () => EventBus | null,
  ) {
    this.stage = params.stage;
    this.from = params.wipeFrom;
    this.held = params.wipe !== null;
    if (params.wipe !== null) this.progress = params.wipe;
  }

  get current(): Stage {
    return this.stage;
  }

  get previous(): Stage {
    return this.from;
  }

  get wiping(): boolean {
    return this.progress < 1;
  }

  /** Eased line position, 0..1 from the left. */
  get line(): number {
    const p = this.progress;
    return this.held ? p : p * p * (3 - 2 * p);
  }

  request(stage: Stage, wipe = true): void {
    if (stage === this.stage && (wipe || !this.wiping)) return;
    this.from = this.stage;
    this.stage = stage;
    this.progress = wipe ? 0 : 1;
    this.bus()?.emit('stage:changed', { from: this.from, to: stage });
  }

  update(dt: number): void {
    if (this.wiping && !this.held) this.progress = Math.min(1, this.progress + dt / WIPE_SECONDS);
  }
}
