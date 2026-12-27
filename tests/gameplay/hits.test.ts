import { describe, expect, it } from 'vitest';
import { bruise } from '../../src/game/racer';

const car = { s: 100, x: 2, yaw: 0, halfLength: 2.3, halfWidth: 1 };
const hit = (at: { s: number; x: number }, yaw = 0, amount = 0.6) => {
  const hits = [0, 0, 0, 0, 0, 0];
  bruise(hits, { ...car, yaw }, at, amount);
  return hits.map((v) => Math.round(v * 100) / 100);
};

describe('where a car is hit', () => {
  it('hurts only the end that was hit', () => {
    expect(hit({ s: 102.3, x: 2 })).toEqual([0.6, 0.6, 0, 0, 0, 0]);
    expect(hit({ s: 97.7, x: 2 })).toEqual([0, 0, 0, 0, 0.6, 0.6]);
  });

  it('tells left from right', () => {
    expect(hit({ s: 102.3, x: 3 })).toEqual([0, 0.6, 0, 0, 0, 0]);
    expect(hit({ s: 100, x: 1 })).toEqual([0, 0, 0.6, 0, 0, 0]);
  });

  it('turns with the car: facing left, the end towards - x is its nose', () => {
    expect(hit({ s: 100, x: -0.3 }, Math.PI / 2)).toEqual([0.6, 0.6, 0, 0, 0, 0]);
    expect(hit({ s: 101, x: 2 }, Math.PI / 2)).toEqual([0, 0, 0, 0.6, 0, 0]);
  });

  it('adds up, and stops at crushed', () => {
    const hits = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 5; i++) bruise(hits, car, { s: 102.3, x: 3 }, 0.4);
    expect(hits).toEqual([0, 1, 0, 0, 0, 0]);
  });
});
