import { expect, test } from 'vitest';
import { Stuck } from '../../src/ui/stuck';

/** Runs for so many seconds and returns when it first said the car is stuck, or null. */
function run(stuck: Stuck, from: number, seconds: number, at: (t: number) => { s: number; trying: boolean }): number | null {
  for (let i = 0; i <= seconds * 60; i++) {
    const { s, trying } = at(i / 60);
    if (stuck.update(from + i / 60, s, 0, trying)) return i / 60;
  }
  return null;
}

test('a car that pushes against a wall is stuck after three seconds, and free once it moves', () => {
  const stuck = new Stuck();
  expect(run(stuck, 10, 5, () => ({ s: 100, trying: true }))).toBeCloseTo(3, 1);
  expect(stuck.update(15.1, 102, 0, true)).toBe(false);
});

test('going back and forth on the spot counts, waiting and driving do not', () => {
  expect(run(new Stuck(), 0, 6, (t) => ({ s: 100 + 0.5 * Math.sin(t * 3), trying: t % 1 > 0.3 }))).toBeCloseTo(3, 1);
  expect(run(new Stuck(), 0, 10, () => ({ s: 100, trying: false }))).toBeNull();
  expect(run(new Stuck(), 0, 10, (t) => ({ s: 100 + t * 3, trying: true }))).toBeNull();
});

test('a rewind and a new run start the count again', () => {
  const stuck = new Stuck();
  expect(run(stuck, 50, 2.5, () => ({ s: 100, trying: true }))).toBeNull();
  expect(run(stuck, 40, 2.5, () => ({ s: 100, trying: true }))).toBeNull();
});
