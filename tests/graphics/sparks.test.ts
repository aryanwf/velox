import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/events';
import { Rng } from '../../src/core/rng';
import type { FrameInfo, GameContext } from '../../src/core/types';
import type { Particles } from '../../src/render/particles';
import { createSparks } from '../../src/render/sparks';

function scene() {
  const bus = new EventBus();
  let drawn = () => 0;
  const particles = { add: (_name: string, _order: number, geometry: { instanceCount: number }) => void (drawn = () => geometry.instanceCount) } as unknown as Particles;
  const ctx = {
    bus, rng: new Rng(1), quality: { name: 'high' }, settings: { motionBlur: 1 }, uniforms: { uPath: {}, uPathZ: {} }, space: { toZ: (s: number) => -s },
  } as unknown as GameContext;
  const move = createSparks(ctx, particles);
  const sim = { time: 10, player: { s: 0, speed: 40 }, feel: { speed: 0, boost: 0 } };
  const at = (time: number) => {
    sim.time = time;
    move({ sim } as unknown as FrameInfo);
    return drawn();
  };
  const touch = (impact: number, slide: number) => bus.emit('game:contact', { impact, slide, x: 5, s: 0, player: true });
  return { at, touch };
}

describe('sparks', () => {
  it('are drawn only while some glow', () => {
    const { at, touch } = scene();
    expect(at(10)).toBe(0);
    touch(12, 0);
    expect(at(10.1)).toBeGreaterThan(0);
    // The clock stands still in the pause, in photo mode and in a paused replay.
    expect(at(10.1)).toBeGreaterThan(0);
    expect(at(11.5)).toBe(0);
  });

  it('fly from scraping along a wall, not only from hits', () => {
    const { at, touch } = scene();
    at(10);
    for (let i = 0; i < 12; i++) touch(0, 30);
    expect(at(10.05)).toBeGreaterThan(0);
  });

  it('are gone when time runs back, and come again when a replay reports the contact', () => {
    const { at, touch } = scene();
    at(10);
    touch(12, 0);
    expect(at(10.1)).toBeGreaterThan(0);
    expect(at(2)).toBe(0);
    touch(12, 0);
    expect(at(2.1)).toBeGreaterThan(0);
  });

  it('do not come back when a new run reaches the time of an old contact', () => {
    const { at, touch } = scene();
    at(10);
    touch(12, 0);
    at(10.1);
    at(0);
    expect(at(10.1)).toBe(0);
  });
});
