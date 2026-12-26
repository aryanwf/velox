import { CHUNK_LENGTH } from '../core/config';
import type { GameContext, WorldModule } from '../core/types';
import { Chunk, createWorldAssets } from './chunk';

/** Metres of street kept behind the player, for the chase camera and mirrors. */
const BEHIND = CHUNK_LENGTH;
/** Refilling a chunk uploads buffers; one per frame avoids a hitch. */
const REFILLS_PER_FRAME = 1;

export function createWorld(ctx: GameContext): WorldModule {
  const assets = createWorldAssets(ctx);
  const count = Math.ceil((ctx.quality.drawDistance + BEHIND) / CHUNK_LENGTH) + 1;
  const chunks = Array.from({ length: count }, () => new Chunk(ctx, assets));

  return {
    stats: { chunks: count },
    update({ sim }) {
      const first = Math.floor((sim.player.s - BEHIND) / CHUNK_LENGTH);
      let refills = 0;
      // Nearest first, so visible gaps are filled before distant ones.
      for (let index = first; index < first + count; index++) {
        const chunk = chunks[((index % count) + count) % count] as Chunk;
        if (chunk.index !== index) {
          const jumped = !(Math.abs(chunk.index - index) <= count);
          if (!jumped && refills >= REFILLS_PER_FRAME) continue;
          chunk.populate(index, ctx.rng.fork('chunk', index));
          refills++;
        }
      }
      for (const chunk of chunks) chunk.place(ctx.space.toZ(chunk.index * CHUNK_LENGTH));
    },
  };
}
