import type { DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import type { GameContext } from '../../src/core/types';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import type { GroundSampler } from '../../src/render/ground';
import { TyreTracks } from '../../src/render/tyreTracks';
import { longDrive, type Part } from '../longDrive';

/** Snow, a wet road and a dry one, in turns along the way, so that every channel is written. */
const ground: GroundSampler = (s, _x, out) => {
  const stretch = Math.floor(s / 300) % 3;
  return Object.assign(out, { snow: stretch === 0 ? 1 : 0, water: stretch === 1 ? 0.8 : 0, rubber: stretch === 0 ? 0 : 1 });
};

describe('tyre tracks on the graphics card', () => {
  it('are what the game holds, after every frame of a long drive', () => {
    const drive = longDrive();
    const uTyreTracks = { value: null as DataTexture | null };
    const card: { held: Uint8Array | null } = { held: null };
    const rows: number[] = [];
    let calls = 0;
    const tracks = new TyreTracks({ uniforms: { uTyreTracks } } as unknown as GameContext, ground, (source, target, first, count) => {
      expect(target).toBe(uTyreTracks.value);
      expect(source).not.toBe(target);
      expect(source.image.data).toBe(target.image.data);
      const { data, width } = source.image as { data: Uint8Array; width: number };
      expect(first + count).toBeLessThanOrEqual(source.image.height);
      // three.js makes room for a picture, with all of it in it, before the first piece.
      card.held ??= data.slice();
      card.held.set(data.subarray(first * width * 4, (first + count) * width * 4), first * width * 4);
      rows.push(count);
      calls++;
    });
    const sentIn = new Map<Part, number>();
    for (const { frame, part, index } of drive.frames()) {
      const before = calls;
      tracks.update(frame, PLAYER_SPECS.h7);
      sentIn.set(part, (sentIn.get(part) ?? 0) + calls - before);
      const { data } = uTyreTracks.value!.image as { data: Uint8Array };
      if (card.held) expect(Buffer.from(card.held.buffer).equals(Buffer.from(data.buffer)), `frame ${index}, ${part}`).toBe(true);
    }
    const data = uTyreTracks.value!.image.data as Uint8Array;
    expect(Buffer.from(card.held!.buffer).equals(Buffer.from(data.buffer))).toBe(true);
    expect(data.some((v) => v > 0)).toBe(true);
    expect(rows.reduce((a, b) => a + b, 0) / rows.length).toBeLessThan(100);
  });

  it('send nothing while nothing changes', () => {
    const uTyreTracks = { value: null };
    let calls = 0;
    const drive = longDrive();
    const tracks = new TyreTracks({ uniforms: { uTyreTracks } } as unknown as GameContext, (_s, _x, out) => Object.assign(out, { snow: 0, water: 0, rubber: 1 }), () => calls++);
    const [first] = drive.frames();
    // A dry road, cars standing on rolling tyres.
    for (let i = 0; i < 30; i++) tracks.update(first!.frame, PLAYER_SPECS.h7);
    expect(calls).toBe(0);
  });
});
