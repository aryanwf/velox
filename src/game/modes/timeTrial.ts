import type { Track } from '../../core/track';
import type { Rules } from './rules';

const LAPS = 3;
/** Metres between two points of a ghost. Kept by distance, not time, so that comparing with it is a lookup. */
const EVERY = 8;

/** A driven lap: when the car was where. Small enough to live in a save. */
export interface Ghost {
  readonly seconds: number;
  /** Hundredths of a second at every EVERY metres. */
  readonly times: readonly number[];
  /** Centimetres across the road, and thousandths of a radian. */
  readonly offsets: readonly number[];
  readonly headings: readonly number[];
}

export interface GhostStore {
  load(trackId: string): Ghost | null;
  store(trackId: string, ghost: Ghost): void;
}

/** Checks a ghost from a save against the track it belongs to. */
export function validGhost(value: unknown, track: Track): Ghost | null {
  const g = value as Partial<Ghost> | null;
  const points = Math.floor(track.length / EVERY) + 1;
  const list = (l: unknown) => Array.isArray(l) && l.length === points && l.every((v) => Number.isFinite(v));
  return g && Number.isFinite(g.seconds) && g.seconds! > 0 && list(g.times) && list(g.offsets) && list(g.headings) ? (g as Ghost) : null;
}

/** Three flying laps alone on a closed circuit, against the clock and the ghost of the best lap. */
export function timeTrial(ghosts: GhostStore): Rules {
  let track!: Track;
  let ghost: Ghost | null = null;
  let times: number[] = [];
  let offsets: number[] = [];
  let headings: number[] = [];
  let lapStart = 0;
  let last: number | null = null;
  let best: number | null = null;
  let laps = 0;
  /** A lap only counts from the line on, and without help or shortcuts. */
  let clean = false;
  let split: { lap: number; number: number; seconds: number; delta: number | null } | null = null;

  const pointAt = (s: number) => Math.floor(track.wrap(s) / EVERY);
  /** Seconds the ghost needed from the line to a point of the lap. */
  const ghostTime = (s: number): number | null => {
    if (!ghost) return null;
    const at = track.wrap(s) / EVERY;
    const i = Math.min(ghost.times.length - 2, Math.floor(at));
    return (ghost.times[i]! + (ghost.times[i + 1]! - ghost.times[i]!) * Math.min(1, at - i)) / 100;
  };

  return {
    best: { label: 'Best lap', unit: 'seconds', better: 'lower' },
    get finish() {
      return (laps + 1) * track.length;
    },
    start(sim, { track: on, seed }) {
      track = on;
      ghost = ghosts.load(track.id);
      best = ghost?.seconds ?? null;
      last = null;
      split = null;
      laps = 0;
      clean = false;
      // A flying start: over the line at speed, so that the first lap already counts.
      sim.reset(seed, { s: -160, speed: 30, traffic: 0 });
      if (ghost) sim.addRival({ name: 'Best lap', kind: 'ghost', style: { pace: 0, caution: 1, skill: 0.5 } }, -160, 0, 0);
    },
    step(sim) {
      const { player } = sim;
      const { s, prevS } = player;
      if (s >= 0 && Math.floor(s / track.length) > Math.floor(prevS / track.length)) {
        const seconds = sim.time - lapStart;
        if (clean) {
          last = seconds;
          laps++;
          if (best === null || seconds < best) {
            best = seconds;
            const points = Math.floor(track.length / EVERY) + 1;
            while (times.length < points) {
              times.push(Math.round(seconds * 100));
              offsets.push(offsets.at(-1) ?? 0);
              headings.push(0);
            }
            ghost = { seconds, times: times.slice(0, points), offsets: offsets.slice(0, points), headings: headings.slice(0, points) };
            ghosts.store(track.id, ghost);
            if (sim.rivals.length === 0) sim.addRival({ name: 'Best lap', kind: 'ghost', style: { pace: 0, caution: 1, skill: 0.5 } }, s, 0, 0);
          }
        }
        if (laps === LAPS) return this.stop(sim);
        lapStart = sim.time;
        times = [];
        offsets = [];
        headings = [];
        clean = true;
      }
      if (clean) {
        const now = sim.time - lapStart;
        for (let i = times.length; i <= pointAt(s); i++) {
          times.push(Math.round(now * 100));
          offsets.push(Math.round(player.x * 100));
          headings.push(Math.round(player.yaw * 1000));
        }
        const lap = Math.floor(s / track.length);
        const passed = track.checkpoints.findIndex((mark) => prevS < lap * track.length + mark && s >= lap * track.length + mark);
        if (passed >= 0 && passed < track.checkpoints.length - 1) {
          const before = ghostTime(track.checkpoints[passed]!);
          split = { lap: lap + 1, number: passed + 1, seconds: now, delta: before === null ? null : now - before };
        }
      }
      const shade = sim.rivals[0];
      if (shade && ghost) {
        // Where the best lap was at this moment of the lap.
        const now = clean ? (sim.time - lapStart) * 100 : 0;
        const { times: at } = ghost;
        let low = 0;
        let high = at.length - 1;
        while (high - low > 1) {
          const middle = (low + high) >> 1;
          if (at[middle]! <= now) low = middle;
          else high = middle;
        }
        const t = Math.min(1, Math.max(0, (now - at[low]!) / Math.max(1, at[high]! - at[low]!)));
        const mix = (list: readonly number[]) => list[low]! + (list[high]! - list[low]!) * t;
        const lap = Math.max(0, Math.floor(s / track.length));
        const place = lap * track.length + (low + t) * EVERY;
        shade.prevS = Math.abs(shade.s - place) > 20 ? place : shade.s;
        shade.prevX = shade.x;
        shade.prevYaw = shade.yaw;
        shade.speed = (EVERY * 100) / Math.max(1, at[high]! - at[low]!);
        shade.s = place;
        shade.x = mix(ghost.offsets) / 100;
        shade.yaw = mix(ghost.headings) / 1000;
      }
      return null;
    },
    stop: () => ({
      title: laps === 0 ? 'No lap finished' : 'Trial over',
      won: laps > 0,
      place: null,
      headline: { label: 'Best lap', value: best ?? 0, unit: 'seconds' },
      counts: laps > 0,
      figures: [
        { label: 'Laps', value: laps, unit: 'count' },
        ...(last !== null ? [{ label: 'Last lap', value: last, unit: 'seconds' } as const] : []),
      ],
    }),
    show(sim, view) {
      const now = clean ? sim.time - lapStart : 0;
      const before = clean ? ghostTime(sim.player.s) : null;
      view.lap = { now: Math.min(LAPS, laps + 1), of: LAPS };
      view.timing = { current: now, last, best, split };
      view.delta = before === null ? null : now - before;
      view.wrongWay = Math.abs(sim.player.yaw) > 1.9 && Math.abs(sim.player.speed) > 3;
    },
  };
}
