/**
 * Whether a reported car state is possible. Positions are distances driven, and no jump is accepted, so checkpoints
 * and laps can only be passed in order.
 */
import type { Track } from '../src/core/track';
import type { CarState } from '../src/net/state';

export const CHECKS = {
  /** m/s: faster than any car here goes. */
  speed: 120,
  /** Metres a car may be ahead of what its speed allows, for uneven timing. */
  slack: 25,
  /** ms that a sample may lie ahead of the room's clock, and behind it. */
  future: 500,
  stale: 10_000,
  /** Metres around the grid slot before the start signal, and m/s. */
  grid: 1.5,
  rolling: 2,
  /** Metres beyond the barrier. */
  side: 1,
  /** Rejected states after which a player is not classified, and how much of one each accepted state makes good. */
  strikes: 20,
  forgive: 0.1,
} as const;

/** What is remembered of one car. It is small, and lives in the attachment of the player's connection. */
export interface Check {
  /** Of the last accepted state; -1 before the first. */
  time: number;
  s: number;
  x: number;
  /** Metres still to spare of the slack. */
  credit: number;
  strikes: number;
}

export const newCheck = (): Check => ({ time: -1, s: 0, x: 0, credit: CHECKS.slack, strikes: 0 });

export interface RaceClock {
  /** Room time of the start signal, and now. */
  readonly start: number;
  readonly now: number;
  readonly grid: { readonly s: number; readonly x: number };
}

/** 'stale' is dropped without blame. An accepted state is remembered in `check`. */
export type Verdict = 'ok' | 'stale' | 'bad';

export function checkState(track: Track, state: CarState, check: Check, { start, now, grid }: RaceClock): Verdict {
  const { time, s, x } = state;
  if (time < now - CHECKS.stale) return 'stale';
  if (time > now + CHECKS.future) return 'bad';
  // A browser that reloaded may be a little behind the time it last gave.
  if (time <= check.time) return time < check.time - 1000 ? 'bad' : 'stale';
  const speed = Math.hypot(state.speed, state.lateral);
  if (speed > CHECKS.speed) return 'bad';
  if (x < track.edge(s, -1) - track.runoff - CHECKS.side || x > track.edge(s, 1) + track.runoff + CHECKS.side) return 'bad';
  if (time < start) {
    if (Math.abs(s - grid.s) > CHECKS.grid || Math.abs(x - grid.x) > CHECKS.grid || speed > CHECKS.rolling) return 'bad';
  } else {
    // Without an earlier state, for example after the room was restored, the car is measured from the grid.
    const seen = check.time >= 0;
    const fromS = seen ? check.s : grid.s;
    const seconds = (time - Math.max(start, check.time)) / 1000;
    const driven = Math.abs(s - fromS);
    const credit = check.credit + CHECKS.speed * seconds * fastest(track, fromS, s, seen ? check.x : grid.x, x) - driven;
    if (credit < 0) return 'bad';
    check.credit = Math.min(CHECKS.slack, credit);
  }
  check.time = time;
  check.s = s;
  check.x = x;
  check.strikes = Math.max(0, check.strikes - CHECKS.forgive);
  return 'ok';
}

/** Most metres of centre line per metre driven on the way: more than 1 on the inside of a bend. */
function fastest(track: Track, from: number, to: number, fromX: number, toX: number): number {
  const steps = Math.min(64, Math.ceil(Math.abs(to - from) / 8) + 1);
  let most = 1;
  for (let i = 0; i <= steps; i++) {
    const s = from + ((to - from) * i) / steps;
    most = Math.max(most, track.progress(s, fromX), track.progress(s, toX));
  }
  return most;
}
