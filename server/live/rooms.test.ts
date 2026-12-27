/**
 * The rooms in `wrangler dev` on this machine, driven by several players over real WebSockets. What it prints was
 * measured here and says nothing about the internet.
 */
import { request } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadTrack } from '../../src/core/tracks';
import { PROTOCOL_VERSION, roomCode } from '../../src/net/protocol';
import { LENGTH, SETTINGS, SITE, Table, car, line, sleep, until, withOrigin, type Player } from './players';
import { remove, start, temporary, type Running } from './wrangler';

const PORT = 18787;

interface Counts {
  objects: number;
  puts: number;
  alarmsSet: number;
  deletes: number;
  alarmReads: number;
  ledgerPuts: number;
  grants: number;
  reports: number;
  units: number;
  reported: { messages: number; connections: number; alarms: number; rows: number };
}

const counts = async () => (await (await fetch(`http://127.0.0.1:${PORT}/test/counts`)).json()) as Counts;
/** Rows a room wrote; the ledger's are in ledgerPuts. */
const written = (c: Counts) => c.puts + c.alarmsSet + c.deletes;

/** One server with a ledger of its own for the tests around it. */
function server(vars: Record<string, string | number> = {}) {
  let folder = '';
  let running: Running;
  const run = async () => {
    const flags = Object.entries(vars).flatMap(([name, value]) => ['--var', `${name}:${value}`]);
    running = await start(['dev', 'live/entry.ts', '--config', 'wrangler.jsonc', '--persist-to', join(folder, 'state'), ...flags], PORT, folder);
  };
  beforeAll(async () => {
    folder = await temporary();
    await run();
  }, 120_000);
  afterAll(async () => {
    await running?.stop();
    await remove(folder);
  });
  return {
    async restart() {
      await running.stop();
      await sleep(500);
      await run();
    },
  };
}

let table: Table;
beforeAll(() => {
  table = new Table(PORT);
});
afterEach(async () => {
  table.end();
  await sleep(300);
  table = new Table(PORT);
});
afterAll(() => table.end());

/** A raw connection, for what the real client would never do. */
async function raw(code: string) {
  const socket = withOrigin(`ws://127.0.0.1:${PORT}/room/${code}`, SITE);
  const got: { t: string; code?: string }[] = [];
  let over = false;
  const closed = new Promise<void>((done) => socket.addEventListener('close', () => ((over = true), done())));
  socket.addEventListener('message', ({ data }) => typeof data === 'string' && got.push(JSON.parse(data)));
  await new Promise((done, failed) => (socket.addEventListener('open', done), socket.addEventListener('error', failed)));
  return { socket, got, closed, isClosed: () => over, error: () => got.find((m) => m.t === 'error')?.code };
}

/** The status of a request as the Worker answers it; fetch() would not send an Upgrade header. */
const status = (path: string, headers: Record<string, string>) =>
  new Promise<number>((done, failed) => {
    const sent = request({ host: '127.0.0.1', port: PORT, path, headers });
    sent.on('response', (response) => done(response.statusCode!)).on('upgrade', (response, socket) => (socket.destroy(), done(response.statusCode!)));
    sent.on('error', failed).end();
  });

/** Ready, raced to the results, with the finish order and times as the speeds make them. */
async function race(players: Player[], during: () => Promise<void> = async () => {}) {
  table.ready();
  await table.all('racing', 15_000);
  await during();
  await table.all('results', (LENGTH / 90) * 1000 + 30_000);
  const results = players[0]!.session.room!.results!;
  for (const p of players) expect(p.session.room!.results).toEqual(results);
  expect(results.map((r) => r.status)).toEqual(players.map(() => 'finished'));
  expect(results.map((r) => r.name)).toEqual([...players].sort((a, b) => b.speed - a.speed).map((p) => p.name));
  for (const result of results) {
    const player = players.find((p) => p.name === result.name)!;
    const metres = LENGTH - loadTrack(SETTINGS.track).gridSlot(player.session.me!.grid).s;
    expect(Math.abs(result.time! / 1000 - metres / player.speed), `${result.name}: seconds off`).toBeLessThan(0.3);
  }
  return results;
}

describe('Rooms', () => {
  const rooms = server();

  it.each([2, 8])('race %i players from a new room to the results and a rematch', async (number) => {
    const players = await table.room(number);
    let before!: Counts;
    let sent = 0;
    await race(players, async () => {
      // The middle of the race: nothing but car states.
      await sleep(2000);
      before = await counts();
      sent = players.reduce((sum, p) => sum + p.traffic.statesSent, 0);
      await sleep(8000);
      const after = await counts();
      const states = players.reduce((sum, p) => sum + p.traffic.statesSent, 0) - sent;
      console.log(`${number} players: ${(states / 8 / number).toFixed(1)} states/s each, round trip ${players.map((p) => p.session.roundTrip!.toFixed(0)).join('/')} ms, ${states} states in 8 s, ${written(after) - written(before)} rows written, ${after.alarmReads - before.alarmReads} alarm reads, ${after.reports - before.reports} ledger reports`);
      expect(states).toBeGreaterThan(number * 8 * 18);
      // A report to the ledger comes with one row for the record; nothing else is written while cars drive.
      expect(written(after) - written(before)).toBeLessThanOrEqual(after.reports - before.reports);
      expect(after.alarmReads).toBe(before.alarmReads);
      expect(after.reports - before.reports).toBeLessThanOrEqual(Math.ceil(states / 2000));
    });
    for (const p of players) {
      expect(p.seen.size).toBe(number - 1);
      expect(p.traffic.statesReceived).toBeGreaterThan(100);
    }

    players[number - 1]!.session.rematch();
    await table.all('lobby', 5000);
    table.ready();
    await table.all('racing', 15_000);
    expect([...players].sort((a, b) => a.session.me!.grid - b.session.me!.grid)[0]!.name).toBe(`p${number - 1}`);
  });

  it('turn away a ninth player, and anybody once the race is on', async () => {
    const players = await table.room(8);
    const ninth = table.join(players[0]!.link.code, 'ninth');
    await until('the ninth is refused', () => ninth.link.problem !== null);
    expect(ninth.link.problem).toBe('full');
    table.players.pop();
    players[7]!.link.leave();
    table.players.pop();
    await until('a place is free', () => players[0]!.session.room!.players.length === 7);
    table.ready();
    await table.all('countdown', 5000);
    const late = table.join(players[0]!.link.code, 'late');
    await until('the late one is refused', () => late.link.problem !== null);
    expect(late.link.problem).toBe('started');
  });

  it('take back a player whose line is cut or goes silent in the middle of a race', async () => {
    const wire = await line(PORT);
    try {
      const host = table.create('p0', 110);
      await until('the room is made', () => host.session.room !== null);
      const guest = table.join(host.link.code, 'p1', 100, wire.port);
      await until('both are in', () => host.session.room?.players.length === 2 && guest.session.room?.players.length === 2);
      const slot = guest.session.slot;
      const back = () => !guest.link.reconnecting && guest.session.phase === 'racing' && host.session.room!.players[1]!.online;
      await race([host, guest], async () => {
        await sleep(1000);
        let from = Date.now();
        wire.cut();
        await until('the cut is noticed', () => guest.link.reconnecting);
        await until('the guest is back', back, 15_000);
        console.log(`Back after a cut line: ${Date.now() - from} ms`);
        expect(guest.session.slot).toBe(slot);
        await sleep(500);
        from = Date.now();
        wire.silence();
        await until('the silence is noticed', () => guest.link.reconnecting, 25_000);
        console.log(`A silent line noticed after ${Date.now() - from} ms`);
        await until('the guest is back again', back, 15_000);
        expect(guest.session.you).not.toBeNull();
      });
    } finally {
      wire.close();
    }
  });

  it('free the seat at once of a player who leaves while the line is being got back', async () => {
    const wire = await line(PORT);
    try {
      const host = table.create('p0');
      await until('the room is made', () => host.session.room !== null);
      const guest = table.join(host.link.code, 'p1', 100, wire.port);
      await until('both are in', () => host.session.room?.players.length === 2 && guest.session.room?.players.length === 2);
      wire.cut();
      await until('the cut is noticed', () => guest.link.reconnecting);
      guest.link.leave();
      await until('the seat is free', () => host.session.room!.players.length === 1, 5000);
    } finally {
      wire.close();
    }
  });

  it('say why for a code without a room, and write nothing for it', async () => {
    const before = await counts();
    const guest = table.join('ABCDEF', 'lost');
    await until('refused', () => guest.link.problem !== null);
    expect(guest.link.problem).toBe('no-room');
    await sleep(500);
    const after = await counts();
    expect(written(after)).toBe(written(before));
    expect([after.grants, after.reports]).toEqual([before.grants, before.reports]);
  });

  it('sleep over sockets that never say who they are, write nothing for them, and let them keep nobody out', async () => {
    const before = await counts();
    const silent = await Promise.all(Array.from({ length: 16 }, () => raw('BCDEFG')));
    const connected = await counts();
    await sleep(25_000);
    expect(silent.map((s) => s.got.length)).toEqual(silent.map(() => 0));
    expect(written(await counts())).toBe(written(before));
    const host = await raw('BCDEFG');
    host.socket.send(JSON.stringify({ t: 'create', v: PROTOCOL_VERSION, name: 'a', car: car(), settings: SETTINGS }));
    await until('the room is made', () => host.got.some((m) => m.t === 'room'));
    expect(host.error()).toBeUndefined();
    await until('the silent are turned away', () => silent.every((s) => s.error() === 'idle'), 5000);
    // Nothing kept the object in memory: it was built again for the player.
    expect((await counts()).objects).toBeGreaterThan(connected.objects);
    host.socket.send(JSON.stringify({ t: 'leave' }));
    await host.closed;
  });

  it('refuse a foreign page, a bad code and a plain request before any room is touched', async () => {
    const before = await counts();
    const upgrade = { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' };
    for (const origin of ['https://example.org', 'https://veloxrace.pages.dev.example.org', 'https://abc.veloxrace.pages.dev', 'null']) {
      expect(await status('/room/ABCDEF', { ...upgrade, Origin: origin }), origin).toBe(403);
    }
    expect(await status('/room/ABCDEF', upgrade)).toBe(403);
    for (const origin of [SITE, 'http://127.0.0.1:5274', 'http://localhost:5173']) expect(await status('/room/ABCDEF', { Origin: origin }), origin).toBe(426);
    for (const code of ['abcdef', 'ABCDE', 'ABCDEFG', 'ABCDE0', 'ABCDEF/x']) expect(await status(`/room/${code}`, { ...upgrade, Origin: SITE }), code).toBe(404);
    expect(await status('/', { Origin: SITE })).toBe(404);
    expect((await counts()).objects).toBe(before.objects);

    const stranger = table.join('ABCDEF', 'stranger', 100, PORT, 'https://example.org');
    await until('refused', () => stranger.link.problem !== null);
    expect(stranger.link.problem).toBe('unreachable');
  });

  it('close an abusive client', async () => {
    const [host] = await table.room(2);
    const code = host!.link.code;
    const garbage = await raw(code);
    garbage.socket.send('{"t":');
    await garbage.closed;
    expect(garbage.error()).toBe('bad-message');
    const old = await raw(code);
    old.socket.send(JSON.stringify({ t: 'join', v: PROTOCOL_VERSION + 1, name: 'x', car: car() }));
    await old.closed;
    expect(old.error()).toBe('version');
    const huge = await raw(code);
    huge.socket.send('x'.repeat(500_000));
    await huge.closed;
    expect(huge.error()).toBe('bad-message');
    const flood = await raw(code);
    flood.socket.send(JSON.stringify({ t: 'join', v: PROTOCOL_VERSION, name: 'flood', car: car() }));
    for (let i = 0; i < 2500; i++) flood.socket.send(JSON.stringify({ t: 'ping', at: i }));
    await flood.closed;
    expect(flood.error()).toBe('rate');
    const crowd = await Promise.all(Array.from({ length: 16 }, () => raw(code)));
    await until('the room holds no more', () => crowd.some((c) => c.error() === 'full'), 5000);
    for (const c of crowd) c.socket.close();
    // The room is as good as before.
    await until('the flooder is gone', () => host!.session.room!.players.filter((p) => p.online).length === 2);
    expect(host!.session.error).toBeNull();
  });

  it('refuse new rooms while the ledger cannot be asked', async () => {
    await fetch(`http://127.0.0.1:${PORT}/test/ledger?broken`);
    try {
      const before = await counts();
      const host = table.create();
      await until('refused', () => host.link.problem !== null);
      expect(host.link.problem).toBe('limit');
      expect(written(await counts())).toBe(written(before));
    } finally {
      await fetch(`http://127.0.0.1:${PORT}/test/ledger`);
    }
  });

  it('sleep between messages and wake with everybody still there', async () => {
    const players = await table.room(2);
    await sleep(1500);
    const before = await counts();
    // Without frames no ping is sent, so nothing reaches the room, and the runtime puts it to sleep.
    const still = players.splice(0);
    table.players.length = 0;
    await sleep(25_000);
    table.players.push(...still);
    still[1]!.session.setReady(true);
    await until('the room answers', () => still[0]!.session.room!.players[1]!.ready, 5000);
    const after = await counts();
    expect(after.objects, 'the object was built again after sleeping').toBeGreaterThan(before.objects);
    expect(still.map((p) => p.session.error)).toEqual([null, null]);
    await race(still);
  });

  it('take up a race again after the server was restarted', async () => {
    const players = await table.room(2);
    const slots = players.map((p) => p.session.slot);
    await race(players, async () => {
      await sleep(1000);
      await rooms.restart();
      await until('both are back', () => players.every((p) => !p.link.reconnecting && p.session.phase === 'racing' && p.session.room!.players.every((q) => q.online)), 40_000);
      expect(players.map((p) => p.session.slot)).toEqual(slots);
    });
  });
});

describe('Rooms with short timeouts and room for two', () => {
  server({ TEST_ROOM: '{"idle":8000,"empty":4000,"grace":3000}', OPEN_ROOMS: 2, STATE_RATE: 10 });

  it('close by their alarms, take their storage with them, and free their place in the ledger', async () => {
    const before = await counts();
    const [first] = await table.room(2);
    expect(first!.session.stateRate).toBe(10);
    const second = table.create('q0');
    await until('the second room is made', () => second.session.room !== null);
    const third = table.create('r0');
    await until('the third is refused', () => third.link.problem !== null);
    expect(third.link.problem).toBe('limit');

    // A player who is gone loses the seat after the grace.
    const gone = await raw(second.link.code);
    gone.socket.send(JSON.stringify({ t: 'join', v: PROTOCOL_VERSION, name: 'q1', car: car() }));
    await until('q1 is in', () => second.session.room!.players.length === 2);
    gone.socket.close();
    let from = Date.now();
    await until('the seat is free', () => second.session.room!.players.length === 1, 10_000);
    expect(Date.now() - from).toBeGreaterThan(2500);

    // An untouched lobby closes.
    from = Date.now();
    await until('the lobbies are closed', () => first!.link.problem !== null && second.link.problem !== null, 20_000);
    expect([first!.link.problem, second.link.problem]).toEqual(['idle', 'idle']);
    await sleep(500);
    const after = await counts();
    expect(after.deletes - before.deletes).toBe(2);
    expect(after.reported.alarms - before.reported.alarms).toBeGreaterThan(0);

    // Their codes are free of them, and so are their places.
    const again = table.join(first!.link.code, 'again');
    await until('nothing there', () => again.link.problem !== null);
    expect(again.link.problem).toBe('no-room');
    const next = table.create('s0');
    await until('a new room is made', () => next.session.room !== null);

    // An empty one closes too.
    const { code } = next.link;
    const rows = (await counts()).deletes;
    next.link.leave();
    await sleep(5500);
    expect((await counts()).deletes).toBe(rows + 1);
    const late = table.join(code, 'late');
    await until('nothing there', () => late.link.problem !== null);
    expect(late.link.problem).toBe('no-room');
  });
});

describe('Rooms that are not to be made', () => {
  server({ ROOMS_A_DAY: 1 });

  it('ask no ledger for a room that is asked for too late', async () => {
    const before = await counts();
    const late = await raw('CDEFGH');
    await sleep(10_500);
    late.socket.send(JSON.stringify({ t: 'create', v: PROTOCOL_VERSION, name: 'late', car: car(), settings: SETTINGS }));
    await late.closed;
    expect(late.error()).toBe('idle');
    const after = await counts();
    expect([after.grants, after.ledgerPuts, written(after)]).toEqual([before.grants, before.ledgerPuts, written(before)]);
  });

  it('write no row for any room that is refused', async () => {
    const host = table.create();
    await until('the room is made', () => host.session.room !== null);
    const before = await counts();
    expect(before.ledgerPuts).toBe(1);
    for (let i = 0; i < 50; i++) {
      const stranger = await raw(roomCode(() => crypto.getRandomValues(new Uint32Array(1))[0]!));
      stranger.socket.send(JSON.stringify({ t: 'create', v: PROTOCOL_VERSION, name: 'x', car: car(), settings: SETTINGS }));
      await stranger.closed;
      expect(stranger.error()).toBe('limit');
    }
    const after = await counts();
    expect(after.grants - before.grants).toBe(50);
    expect([after.ledgerPuts, written(after)]).toEqual([before.ledgerPuts, written(before)]);
  });
});

describe('A player who does nothing but change the lobby', () => {
  server({ TEST_ROOM: '{"changes":1000000}', NEW_ROOM_UNITS: 300, SHUTDOWN_UNITS: 400 });

  it('is counted by the rows that writes, also across sleep, and shut down long before rows run out', async () => {
    const [host, guest] = await table.room(2);
    let ready = false;
    const toggle = async (times: number) => {
      for (let i = 0; i < times && !guest!.link.problem; i++) {
        guest!.session.setReady((ready = !ready));
        await sleep(10);
      }
    };
    await toggle(60);
    await sleep(500);
    const before = await counts();
    expect(before.puts).toBeGreaterThanOrEqual(60);
    expect(before.reports).toBe(0);
    // The alarm stays where it is while the lobby keeps moving its own end further off.
    expect(before.alarmsSet).toBeLessThanOrEqual(2);
    // Asleep, what was not yet reported must not be forgotten.
    const still = table.players.splice(0);
    await sleep(15_000);
    table.players.push(...still);
    await toggle(1000);
    await until('both are shut down', () => [host!, guest!].every((p) => p.link.problem !== null), 10_000);
    expect(guest!.link.problem).toBe('limit');
    await sleep(500);
    const after = await counts();
    expect(after.objects).toBeGreaterThan(before.objects);
    // Every row the room wrote has reached the ledger: the record and the alarm once more for deleting them.
    expect(after.reported.rows).toBe(after.puts + after.alarmsSet + 2 * after.deletes);
    expect(after.units).toBeGreaterThanOrEqual(400);
    expect(after.puts).toBeLessThan(500);
    console.log(`Shut down after ${after.puts} rows written for the record and ${after.alarmsSet} for the alarm, at ${after.units.toFixed(0)} units`);
  });
});

describe('A room whose ledger does not answer', () => {
  server({ TEST_ROOM: '{"changes":1000000}' });

  it('tries again only after as much use again, and then delivers what it counted', async () => {
    const [host, guest] = await table.room(2);
    let ready = false;
    const toggle = async (times: number) => {
      for (let i = 0; i < times; i++) {
        guest!.session.setReady((ready = !ready));
        await sleep(10);
      }
      await sleep(500);
    };
    await fetch(`http://127.0.0.1:${PORT}/test/ledger?broken`);
    await toggle(300);
    const broken = await counts();
    expect(broken.reports).toBeGreaterThanOrEqual(1);
    expect(broken.reports).toBeLessThanOrEqual(4);
    // One row for each change, and two for each try.
    expect(broken.puts).toBeLessThan(330);
    await fetch(`http://127.0.0.1:${PORT}/test/ledger`);
    await toggle(150);
    expect((await counts()).reported.rows).toBeGreaterThanOrEqual(300);
    expect([host!.link.problem, guest!.link.problem]).toEqual([null, null]);
  });

  it('ends a room rather than let it write on uncounted', async () => {
    const [host, guest] = await table.room(2);
    await fetch(`http://127.0.0.1:${PORT}/test/ledger?broken`);
    try {
      const before = await counts();
      let ready = false;
      for (let i = 0; i < 2000 && !guest!.link.problem; i++) {
        guest!.session.setReady((ready = !ready));
        await sleep(10);
      }
      await until('both are shut down', () => [host!, guest!].every((p) => p.link.problem !== null), 10_000);
      expect([host!.link.problem, guest!.link.problem]).toEqual(['limit', 'limit']);
      expect(written(await counts()) - written(before)).toBeLessThan(1200);
    } finally {
      await fetch(`http://127.0.0.1:${PORT}/test/ledger`);
    }
  });
});

describe('Rooms on a small budget', () => {
  server({ NEW_ROOM_UNITS: 60, SHUTDOWN_UNITS: 80 });

  it('shut a running race down when the day’s units are used up, and open no new room', async () => {
    const players = await table.room(8);
    table.ready();
    await table.all('racing', 15_000);
    await until('the race is shut down', () => players.every((p) => p.link.problem !== null), 40_000).catch(async (error) => {
      throw new Error(`${error.message}: ${JSON.stringify(await counts())} ${players.map((p) => `${p.session.phase} ${p.link.problem} sent ${p.traffic.statesSent}`).join(', ')}`);
    });
    expect(players.map((p) => p.link.problem)).toEqual(players.map(() => 'limit'));
    const { reported, reports, deletes } = await counts();
    console.log(`Shut down after ${reported.messages} messages and ${reported.connections} connections in ${reports} reports`);
    expect(deletes).toBe(1);
    const host = table.create();
    await until('refused', () => host.link.problem !== null);
    expect(host.link.problem).toBe('limit');
  });
});
