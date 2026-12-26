import { Vector4 } from 'three';
import type { FrameInfo, GameContext } from '../core/types';

export const LENS_DROPS = 16;
/** Vanishing point on screen, 0..1 from the bottom left. */
const CENTRE = [0.5, 0.575] as const;

/**
 * Raindrops that sit on the lens. Each stays put for a few hundred metres, then the wind pushes it outwards and a new one
 * takes its place. Driven by distance, so they rest when the car stands and rush off when it is fast.
 */
export class LensDrops {
  /** x and y in screen heights from the bottom left, radius in screen heights, stretch away from the centre. */
  readonly drops = Array.from({ length: LENS_DROPS }, () => new Vector4());
  private readonly seeds: { x: number; y: number; size: number; start: number; stay: number }[];

  constructor(private readonly ctx: GameContext) {
    const rng = ctx.rng.fork('lens');
    this.seeds = this.drops.map(() => {
      // Few near the middle: the player has to see the road.
      let x = 0;
      let y = 0;
      do {
        x = rng.next();
        y = rng.next();
      } while (Math.hypot(x - CENTRE[0], y - CENTRE[1]) < 0.22);
      return { x, y, size: rng.range(0.0032, 0.0085), start: rng.next(), stay: rng.range(500, 1100) };
    });
  }

  update(frame: FrameInfo, aspect: number, rain: number): void {
    const { s } = frame.sim.player;
    this.drops.forEach((drop, i) => {
      const { x, y, size, start, stay } = this.seeds[i]!;
      const shown = this.ctx.settings.lensDrops && i < LENS_DROPS * Math.min(1, rain);
      const phase = (start + s / stay) % 1;
      const slide = Math.max(0, (phase - 0.86) / 0.14);
      const away = slide * slide * 0.7;
      const dx = x - CENTRE[0];
      const dy = y - CENTRE[1];
      const length = Math.hypot(dx, dy) || 1;
      const grow = Math.min(1, phase / 0.02);
      drop.set(
        (x + (dx / length) * away) * aspect,
        y + (dy / length) * away,
        shown ? size * grow * (1 - 0.4 * slide) : 0,
        1 + slide * 3.5 + frame.sim.feel.speed * 0.35,
      );
    });
  }
}
