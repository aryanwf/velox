import { Rng } from './rng';

/** Tile period in metres; divides ORIGIN_STEP so puddles do not jump at an origin shift. */
export const PUDDLE_TILE = 32;
const SIZE = 256;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** One tileable puddle mask (0 = damp, 1 = standing water), read by the GPU as uPuddleMap and by the CPU here. */
export class WetnessField {
  readonly size = SIZE;
  readonly data = new Uint8Array(SIZE * SIZE);

  constructor(rng: Rng) {
    const octaves = [4, 8, 16, 32].map((cells, i) => ({
      cells,
      weight: 0.5 ** i,
      lattice: Float32Array.from({ length: cells * cells }, () => rng.next()),
    }));
    const total = octaves.reduce((sum, o) => sum + o.weight, 0);
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        let v = 0;
        for (const { cells, weight, lattice } of octaves) {
          const x = (i / SIZE) * cells;
          const y = (j / SIZE) * cells;
          const x0 = Math.floor(x);
          const y0 = Math.floor(y);
          const at = (a: number, b: number) => lattice[(b % cells) * cells + (a % cells)] as number;
          const fx = smooth(x - x0);
          const fy = smooth(y - y0);
          const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
          const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
          v += weight * (top * (1 - fy) + bottom * fy);
        }
        const t = Math.min(1, Math.max(0, (v / total - 0.42) / 0.2));
        this.data[j * SIZE + i] = Math.round(255 * smooth(t));
      }
    }
  }

  /** Nearest texel; same mapping as the shader: uv = (x, z) / PUDDLE_TILE with z = -s. */
  puddleAt(x: number, s: number): number {
    const wrap = (v: number) => Math.floor((v / PUDDLE_TILE - Math.floor(v / PUDDLE_TILE)) * SIZE) % SIZE;
    return (this.data[wrap(-s) * SIZE + wrap(x)] as number) / 255;
  }
}
