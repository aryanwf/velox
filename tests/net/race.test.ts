/**
 * Whole races through the real client and room code, the cars driven by the game's physics. Set NET_REPORT=1 to see
 * what was measured; it is a simulation, not a measurement of any real network.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { loadTrack } from '../../src/core/tracks';
import { carState, type CarState } from '../../src/net/state';
import { at, crossing, drive } from './drive';
import { SETTINGS, World, type Client, type Line } from './network';

const track = loadTrack(SETTINGS.track);
const recorded = new Map<string, CarState[]>();
/** Each player drives a little differently, from whichever place on the grid. */
function driveOf(player: number, grid: number): CarState[] {
  const key = `${player} ${grid}`;
  let trace = recorded.get(key);
  if (!trace) recorded.set(key, (trace = drive({ track: track.id, slot: grid, seconds: 90, skill: 0.72 - player * 0.025 })));
  return trace;
}
const finishes = new Map<CarState[], number>();
/** Seconds from the start to the line. */
function finishOf(trace: CarState[]): number {
  let seconds = finishes.get(trace);
  if (seconds === undefined) finishes.set(trace, (seconds = crossing(trace, track.length)));
  return seconds;
}

interface Measured {
  errors: number[];
  lags: number[];
  behind: number[];
  /** Messages a second from one player while all are driving. */
  rate: number;
}

/** Puts the players into a room, races once, asks for a rematch and starts it. */
function race(players: number, line: Line, stateRate: number) {
  const world = new World({ stateRate });
  const clients: Client[] = [world.host('p0', line)];
  world.run(1000);
  for (let i = 1; i < players; i++) clients.push(world.guest(`p${i}`, line));
  const measured: Measured = { errors: [], lags: [], behind: [], rate: 0 };
  const own = carState();
  const seen = carState();
  const truth = carState();
  const gridOf = (client: Client) => client.session.me!.grid;
  const traceOf = (client: Client) => driveOf(clients.indexOf(client), gridOf(client));
  const play = () => {
    for (const client of clients) {
      const { session } = client;
      const startsIn = session.startsIn;
      session.frame(startsIn === null ? null : at(traceOf(client), -startsIn / 1000, own));
    }
    for (const viewer of clients) {
      const { session } = viewer;
      if (session.phase !== 'racing' || session.startsIn! > -2000) continue;
      for (const other of clients) {
        if (other === viewer || !session.remote(other.session.slot!, seen)) continue;
        const trace = traceOf(other);
        const seconds = (session.shown(other.session.slot!).at - session.room!.start!) / 1000;
        // A finished car sends seldom, and is measured no more.
        if (seconds < 1 || seconds > finishOf(trace)) continue;
        at(trace, seconds, truth);
        measured.errors.push(Math.hypot(seen.s - truth.s, seen.x - truth.x));
        const lag = session.roomTime - session.shown(other.session.slot!).at;
        measured.lags.push(lag);
        measured.behind.push((truth.speed * lag) / 1000);
      }
    }
  };

  world.run(2000, play);
  for (const client of clients) client.session.setReady(true);
  world.run(1000, play);
  expect(clients.map((c) => c.session.phase)).toEqual(clients.map(() => 'countdown'));
  world.run(10_000, play);
  const sent = clients[0]!.sent;
  world.run(20_000, play);
  measured.rate = (clients[0]!.sent - sent) / 20;
  const expected = clients.map((client) => ({ name: client.session.me!.name, time: finishOf(traceOf(client)) * 1000 })).sort((a, b) => a.time - b.time);
  for (let i = 0; i < 90 && clients.some((c) => c.session.phase !== 'results'); i++) world.run(1000, play);

  const results = clients[0]!.session.room!.results!;
  for (const client of clients) {
    expect(client.session.error).toBeNull();
    expect(client.session.room!.results).toEqual(results);
  }
  expect(results.map((r) => r.status)).toEqual(clients.map(() => 'finished'));
  results.forEach((result, i) => {
    expect(Math.abs(result.time! - expected[i]!.time), `${result.name}, place ${i + 1}`).toBeLessThan(80);
    // Closer than this, and either may be first.
    if (expected.every((e, j) => j === i || Math.abs(e.time - expected[i]!.time) > 120)) expect(result.name).toBe(expected[i]!.name);
  });

  clients[players - 1]!.session.rematch();
  world.run(1000, play);
  expect(clients.map((c) => c.session.phase)).toEqual(clients.map(() => 'lobby'));
  for (const client of clients) client.session.setReady(true);
  world.run(8000, play);
  expect(clients.map((c) => c.session.phase)).toEqual(clients.map(() => 'racing'));
  const finishOrder = results.map((r) => r.slot);
  expect([...clients].sort((a, b) => gridOf(a) - gridOf(b)).map((c) => c.session.slot)).toEqual(finishOrder.reverse());
  return { world, clients, measured };
}

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
const share = (values: number[], q: number) => sorted(values)[Math.floor(q * (values.length - 1))]!;
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

const table: Record<string, unknown>[] = [];
afterAll(() => {
  if (process.env['NET_REPORT']) console.table(table);
});

function report(name: string, players: number, stateRate: number, { errors, lags, behind, rate }: Measured): void {
  table.push({
    case: name, players, 'states/s': stateRate, 'error p50 m': share(errors, 0.5).toFixed(3), 'p95 m': share(errors, 0.95).toFixed(3), 'max m': share(errors, 1).toFixed(2),
    'shown late ms': Math.round(mean(lags)), 'behind m': mean(behind).toFixed(1), 'msg/s/player': rate.toFixed(1),
    // 20 incoming messages count as one of 100,000 requests a day.
    'race h/day': ((100_000 * 20) / (rate * players) / 3600).toFixed(1),
  });
}

describe('A race', () => {
  it.each([[20, 2, 30], [20, 8, 250], [10, 2, 250], [10, 8, 80]])('at %i states a second with %i players, %i ms from one to another', (stateRate, players, delay) => {
    const { measured } = race(players, { delay: delay / 2, jitter: delay / 4 }, stateRate);
    report(`${delay} ms`, players, stateRate, measured);
    expect(share(measured.errors, 0.95)).toBeLessThan(0.15);
    expect(share(measured.errors, 1)).toBeLessThan(1);
    expect(mean(measured.lags)).toBeLessThan(delay + delay / 2 + 200);
    expect(measured.rate).toBeGreaterThan(stateRate - 1);
    expect(measured.rate).toBeLessThan(stateRate + 0.5);
  }, 60_000);

  it.each([
    [20, '80 ms, a stall of 1 s every 9 s', { delay: 40, jitter: 20, stall: { every: 9000, for: 1000 } }, 60],
    [10, '150 ms, 10 % of states lost', { delay: 75, jitter: 40, loss: 0.1 }, 3],
  ] as const)('at %i states a second over a poor line: %s', (stateRate, name, line, worst) => {
    const { measured } = race(2, line, stateRate);
    report(name, 2, stateRate, measured);
    expect(share(measured.errors, 0.5)).toBeLessThan(0.15);
    expect(share(measured.errors, 1)).toBeLessThan(worst);
  }, 60_000);
});

describe('Coming back', () => {
  it('takes up a race again after the page is loaded anew', () => {
    const world = new World();
    const a = world.host('a');
    world.run(500);
    const b = world.guest('b');
    const own = carState();
    const trace = driveOf(0, 1);
    const frame = (client: Client) => () => {
      a.session.frame(a.session.startsIn === null ? null : at(driveOf(1, 0), -a.session.startsIn / 1000, own));
      client.session.frame(client.session.startsIn === null ? null : at(trace, -client.session.startsIn / 1000, own));
    };
    world.run(1500, frame(b));
    a.session.setReady(true);
    b.session.setReady(true);
    world.run(15_000, frame(b));
    const { token, slot } = b.session;
    b.cut();
    expect(b.session.error).toBe('lost');
    world.run(8000, frame(b));
    expect(a.session.room!.players[1]!.online).toBe(false);
    const again = world.join({ kind: 'resume', token: token! });
    world.run(1000, frame(again));
    expect(again.session.slot).toBe(slot);
    expect(again.session.phase).toBe('racing');
    // Where the room last saw the car, and the other car to draw at once.
    expect(again.session.you!.s).toBeCloseTo(at(trace, (again.session.you!.time - again.session.room!.start!) / 1000, own).s, -1);
    expect(again.session.remote(a.session.slot!, own)).toBe(true);
    world.run(5000, frame(again));
    expect(a.session.room!.players[1]!).toMatchObject({ online: true, out: null });
    expect(a.session.remote(slot!, own)).toBe(true);
    expect(own.s).toBeGreaterThan(at(trace, -a.session.startsIn! / 1000 - 2, carState()).s);
  });

  it('gives a plain reason when the room cannot be had', () => {
    const world = new World();
    const lost = world.guest('x');
    world.run(500);
    expect(lost.session.phase).toBe('closed');
    expect(lost.session.error).toBe('no-room');
    const host = world.host('a');
    world.run(500);
    host.session.leave();
    expect(host.session.error).toBe('closed');
  });
});
