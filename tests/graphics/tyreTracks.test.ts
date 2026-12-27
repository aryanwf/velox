import { describe, expect, it } from 'vitest';
import type { FrameInfo, GameContext, PlayerState } from '../../src/core/types';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import { createPlayerState } from '../../src/game/racer';
import { TyreTracks } from '../../src/render/tyreTracks';

/** Drives 20 m on dry asphalt with the rear wheels sliding this much, and returns the darkest rubber left behind. */
function rubberAfter(slip: number): number {
  const uTyreTracks = { value: null as { image: { data: Uint8Array } } | null };
  const tracks = new TyreTracks({ uniforms: { uTyreTracks } } as unknown as GameContext, (_s, _x, out) => Object.assign(out, { snow: 0, water: 0, rubber: 1 }), () => {});
  const player = createPlayerState() as PlayerState;
  player.speed = 25;
  player.wheels.forEach((wheel, i) => Object.assign(wheel, { slip: i > 1 ? slip : 0, load: 1 }));
  const traffic: never[] = [];
  for (let s = 100; s <= 120; s += 0.4) {
    Object.assign(player, { prevS: s, s });
    tracks.update({ alpha: 1, dt: 1 / 60, sim: { player, traffic, rivals: traffic } } as unknown as FrameInfo, PLAYER_SPECS.h7);
  }
  const { data } = uTyreTracks.value!.image;
  let most = 0;
  for (let i = 2; i < data.length; i += 4) most = Math.max(most, data[i]!);
  return most;
}

describe('skid marks', () => {
  it('come from sliding tyres and not from rolling ones', () => {
    expect(rubberAfter(0)).toBe(0);
    expect(rubberAfter(1)).toBeGreaterThan(200);
    expect(rubberAfter(0.5)).toBeGreaterThan(40);
  });
});
