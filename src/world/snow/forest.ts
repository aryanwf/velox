import { Color } from 'three';
import type { GameContext } from '../../core/types';
import { TREES, type Tree, type TreeName } from '../shared/conifers';
import type { SnowField } from './field';

/** Share of each kind in the thick of the forest. */
const MIX: Readonly<Record<string, number>> = { spruce_tall: 0.27, spruce_mid: 0.29, spruce_slim: 0.22, fir_wide: 0.12, young: 0.08, snag: 0.02 };
/** The forest of the whole route: dense, with clearings, and open to the lake. */
export function planTrees(ctx: GameContext, field: SnowField): Tree[] {
  const rng = ctx.rng.fork('forest');
  const { track, quality } = ctx;
  const trees: Tree[] = [];
  const cell = 5.2;
  const names = Object.entries(MIX).filter(([name]) => name in TREES) as [TreeName, number][];
  for (let s = -120; s < track.length + 700; s += cell) {
    const p = field.profile(s);
    const at = Math.min(track.length - 1, Math.max(0, s));
    const curve = track.curvature(at);
    for (const side of [-1, 1] as const) {
      const room = p.room[side < 0 ? 0 : 1];
      for (let d = 0; d < 135; d += cell * (d < 45 ? 1 : 1.35)) {
        // The numbers are drawn before anything is decided, so every quality preset has the same forest.
        const [a, b, keep, kind, size, yaw, shade] = [rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next()] as const;
        const out = p.half + p.shore + track.runoff + 0.8 + d + a * cell;
        const x = side * out;
        const here = s + b * cell;
        if (out > room - 2 || x * curve > 0.8 || (p.apron > 0.05 && out < p.half + 21)) continue;
        const thick = field.forest(here, x);
        // Open at the edge in places, closed further in.
        const chance = Math.min(1, thick * (d < 8 ? 0.62 : 0.86)) * (d > 45 ? 0.75 : 1);
        if (keep > chance || (d > 60 && keep > quality.propDensity * chance)) continue;
        let left = kind * names.reduce((sum, [, w]) => sum + w, 0);
        let type = names[0]![0];
        for (const [name, weight] of names) {
          type = name;
          if ((left -= weight) <= 0) break;
        }
        if (d < 10 && shade < 0.22 && 'young' in TREES) type = 'young' as TreeName;
        const tone = 0.82 + 0.3 * shade;
        trees.push({
          type, s: here, x, y: field.height(here, x) - 0.15, yaw: yaw * Math.PI * 2, scale: 0.78 + 0.5 * size * size + (d > 30 ? 0.1 : 0),
          tint: new Color(tone * (0.96 + 0.08 * a), tone, tone * (0.97 + 0.06 * b)),
        });
      }
    }
  }
  return trees.sort((a, b) => a.s - b.s);
}
