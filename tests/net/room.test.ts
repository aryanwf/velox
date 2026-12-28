import { describe, expect, it } from 'vitest';
import { loadTrack } from '../../src/core/tracks';
import { MAX_PLAYERS, PROTOCOL_VERSION, type Reason, type RoomView, type ServerMessage } from '../../src/net/protocol';
import { STATE_BYTES, carState, encodeState, type CarState } from '../../src/net/state';
import { CHECKS } from '../../server/checks';
import { ROOM, Room, type Output, type RoomOptions } from '../../server/room';
import { SETTINGS, car, random } from './network';

const track = loadTrack(SETTINGS.track);

/** Talks to a room message by message, on a clock that only moves when told. */
class Host {
  now = 5_000_000_000;
  room: Room;
  out!: Output;
  private readonly inbox = new Map<string, (ServerMessage | Uint8Array)[]>();
  readonly closed = new Set<string>();
  /** Rows a host would write: for the record, and for moving the alarm. */
  writes = 0;
  alarms = 0;
  private alarm: number | null = null;

  constructor(options: Partial<RoomOptions> = {}) {
    this.room = new Room({ random: random(), ...options });
  }

  take(out: Output): Output {
    this.out = out;
    if (out.changed) this.writes++;
    // As a host does: only to ring sooner than it is set to.
    if (out.deadline !== null && (this.alarm === null || out.deadline < this.alarm)) {
      this.alarm = out.deadline;
      this.alarms++;
    }
    for (const { to, data } of out.send) {
      const box = this.inbox.get(to) ?? [];
      box.push(typeof data === 'string' ? (JSON.parse(data) as ServerMessage) : data);
      this.inbox.set(to, box);
    }
    for (const id of out.close) this.closed.add(id);
    return out;
  }

  wait(ms: number): Output {
    this.now += ms;
    if (this.alarm !== null && this.alarm <= this.now) this.alarm = null;
    return this.take(this.room.alarm(this.now));
  }

  connect(id: string): Output {
    return this.take(this.room.connect(id, this.now));
  }

  send(id: string, message: unknown): Output {
    const data = typeof message === 'string' || message instanceof Uint8Array ? message : JSON.stringify(message);
    return this.take(this.room.message(id, data, this.now));
  }

  drop(id: string): Output {
    return this.take(this.room.disconnect(id, this.now));
  }

  create(id = 'a', settings = {}): void {
    this.connect(id);
    this.send(id, { t: 'create', v: PROTOCOL_VERSION, name: id, car: car(), settings: { ...SETTINGS, ...settings } });
  }

  join(id: string): void {
    this.connect(id);
    this.send(id, { t: 'join', v: PROTOCOL_VERSION, name: id, car: car() });
  }

  ready(...ids: string[]): void {
    for (const id of ids) this.send(id, { t: 'ready', ready: true });
  }

  got(id: string) {
    return this.inbox.get(id) ?? [];
  }

  last<T extends ServerMessage['t']>(id: string, t: T) {
    return this.got(id).filter((m): m is Extract<ServerMessage, { t: T }> => !(m instanceof Uint8Array) && m.t === t).at(-1);
  }

  view(id = 'a'): RoomView {
    return this.last(id, 'room')!.room;
  }

  error(id: string): Reason | undefined {
    return this.last(id, 'error')?.code;
  }

  token(id: string): string {
    return this.last(id, 'welcome')!.token;
  }

  relayed(id: string): Uint8Array[] {
    return this.got(id).filter((m) => m instanceof Uint8Array);
  }

  /** Room time now. */
  get t(): number {
    return this.now - this.room.save()!.created;
  }

  gridOf(id: string): number {
    const { slot } = this.last(id, 'welcome')!;
    return this.view(id).players.find((p) => p.slot === slot)!.grid;
  }

  state(id: string, more: Partial<CarState>): Output {
    const bytes = new Uint8Array(STATE_BYTES);
    const grid = track.gridSlot(this.gridOf(id));
    encodeState({ ...carState(), time: this.t, s: grid.s, x: grid.x, ...more }, bytes);
    return this.send(id, bytes);
  }

  /** Drives each car from its grid slot to the finish line at its own speed in m/s, all at the same time. */
  race(speeds: Record<string, number>, until = (_: number) => false): void {
    const view = this.view(Object.keys(speeds)[0]!);
    this.wait(view.start! - this.t);
    const start = this.t;
    const line = view.settings.laps * track.length;
    const going = new Set(Object.keys(speeds));
    while (going.size > 0) {
      this.now += 100;
      const seconds = (this.t - start) / 1000;
      if (until(seconds)) return;
      for (const id of going) {
        const grid = track.gridSlot(this.gridOf(id));
        const s = grid.s + speeds[id]! * seconds;
        this.state(id, { s, speed: speeds[id]! });
        if (s >= line) going.delete(id);
      }
    }
  }
}

/** A room whose players are ready: in its countdown. */
function started(...others: string[]): Host {
  const host = new Host();
  host.create('a');
  for (const id of ['b', ...others]) host.join(id);
  host.ready('a', 'b', ...others);
  return host;
}

describe('Lobby', () => {
  it('is made by its creator, who hosts it, and filled by others', () => {
    const host = new Host({ stateRate: 14 });
    host.create('a');
    host.join('b');
    expect(host.last('b', 'welcome')).toMatchObject({ slot: 1, stateRate: 14, you: null });
    expect(host.token('a')).toMatch(/^[0-9a-f]{32}$/);
    expect(host.token('a')).not.toBe(host.token('b'));
    expect(host.view()).toMatchObject({ phase: 'lobby', host: 0, stateRate: 14, start: null, settings: SETTINGS, results: null });
    expect(host.view('a')).toEqual(host.view('b'));
    expect(host.view().players.map((p) => [p.slot, p.name, p.ready, p.online])).toEqual([[0, 'a', false, true], [1, 'b', false, true]]);
  });

  it('keeps the state rate between 10 and 20', () => {
    expect([4, 10, 15, 50, NaN].map((stateRate) => new Room({ random: random(), stateRate }).stateRate)).toEqual([10, 10, 15, 20, 20]);
  });

  it('starts when at least two are there and all are ready', () => {
    const host = new Host();
    host.create('a');
    host.ready('a');
    expect(host.view().phase).toBe('lobby');
    host.join('b');
    expect(host.view().phase).toBe('lobby');
    host.ready('b');
    expect(host.view()).toMatchObject({ phase: 'countdown', start: host.t + ROOM.countdown });
    expect(host.view().players.map((p) => p.grid)).toEqual([0, 1]);
  });

  it('does not start with a ready player whose connection has gone silent', () => {
    const host = new Host();
    host.create('a');
    host.join('b');
    host.join('c');
    host.ready('a', 'b');
    host.now += ROOM.silent + 1;
    host.send('a', { t: 'ping', at: 1 });
    host.ready('c');
    expect(host.view('c').phase).toBe('lobby');
    expect(host.view('c').players.map((p) => p.ready)).toEqual([true, false, true]);
    // A connection that was only quiet says so again.
    host.ready('b');
    expect(host.view().phase).toBe('countdown');
  });

  it('takes settings from the host only, and asks everybody again', () => {
    const host = new Host();
    host.create('a');
    host.join('b');
    host.join('c');
    host.ready('a', 'b');
    host.send('b', { t: 'settings', settings: { ...SETTINGS, laps: 5 } });
    host.send('a', { t: 'settings', settings: { ...SETTINGS, laps: 5, max: 2 } });
    expect(host.view().settings).toEqual(SETTINGS);
    host.send('a', { t: 'settings', settings: { ...SETTINGS, laps: 5, track: 'ringway' } });
    expect(host.view().settings).toMatchObject({ laps: 5, track: 'ringway' });
    expect(host.view().players.every((p) => !p.ready)).toBe(true);
    host.send('b', { t: 'car', name: 'Bee', car: { ...car(), model: 'gt' } });
    expect(host.view().players[1]).toMatchObject({ name: 'Bee', car: { model: 'gt' } });
  });

  it('hands the host on when the creator leaves', () => {
    const host = new Host();
    host.create('a');
    host.join('b');
    host.join('c');
    host.send('a', { t: 'leave' });
    expect(host.closed).toContain('a');
    expect(host.view('b')).toMatchObject({ host: 1 });
    expect(host.view('b').players).toHaveLength(2);
  });

  it.each([
    ['no-room', (h: Host) => h.join('x')],
    ['taken', (h: Host) => (h.create('a'), h.create('x'))],
    ['full', (h: Host) => (h.create('a', { max: 2 }), h.join('b'), h.join('x'))],
    ['started', (h: Host) => (h.create('a'), h.join('b'), h.ready('a', 'b'), h.join('x'))],
    ['token', (h: Host) => (h.create('a'), h.connect('x'), h.send('x', { t: 'resume', v: PROTOCOL_VERSION, token: 'f'.repeat(32) }))],
    ['version', (h: Host) => (h.connect('x'), h.send('x', { t: 'join', v: 99 }))],
    ['bad-message', (h: Host) => (h.connect('x'), h.send('x', 'hello'))],
    ['bad-message', (h: Host) => (h.create('x'), h.send('x', JSON.stringify({ t: 'rematch', pad: 'x'.repeat(3000) })))],
    ['bad-message', (h: Host) => (h.connect('x'), h.send('x', new Uint8Array(STATE_BYTES)))],
    ['bad-message', (h: Host) => (h.create('x'), h.send('x', new Uint8Array(4000)))],
    ['bad-message', (h: Host) => (h.connect('x'), h.send('x', { t: 'ready', ready: true }))],
    ['bad-message', (h: Host) => (h.create('x'), h.send('x', { t: 'join', v: PROTOCOL_VERSION, name: 'x', car: car() }))],
  ] as const)('turns a connection away: %s', (reason, act) => {
    const host = new Host();
    act(host);
    expect(host.error('x')).toBe(reason);
    expect(host.closed).toContain('x');
  });

  it(`holds up to ${MAX_PLAYERS} players and 16 connections`, () => {
    const host = new Host();
    host.create('p0');
    for (let i = 1; i < MAX_PLAYERS; i++) host.join(`p${i}`);
    expect(host.view('p0').players).toHaveLength(MAX_PLAYERS);
    for (let i = MAX_PLAYERS; i < ROOM.connections; i++) host.connect(`p${i}`);
    host.connect('x');
    expect(host.error('x')).toBe('full');
  });

  it('closes a connection that sends too much, and not one that keeps to the pace', () => {
    const host = new Host();
    host.create('a');
    host.join('b');
    for (let i = 0; i < 400; i++) {
      host.now += 1000 / 25;
      host.send('a', { t: 'ping', at: i });
    }
    // Four seconds of a stalled line, delivered at once.
    for (let i = 0; i < 80; i++) host.send('a', { t: 'ping', at: i });
    expect(host.error('a')).toBeUndefined();
    for (let i = 0; i < ROOM.burst + 1; i++) host.send('b', { t: 'ping', at: i });
    expect(host.error('b')).toBe('rate');
    expect(host.closed).toContain('b');
  });

  it('answers a ping with the room time', () => {
    const host = new Host();
    host.create('a');
    host.now += 1234;
    host.send('a', { t: 'ping', at: 99 });
    expect(host.last('a', 'pong')).toEqual({ t: 'pong', at: 99, now: 1234 });
  });
});

describe('Race in the room', () => {
  it('passes each accepted state on to the others at once, and no refused one', () => {
    const host = started('c');
    host.wait(ROOM.countdown);
    host.now += 100;
    const grid = track.gridSlot(0);
    host.state('a', { s: grid.s + 1, speed: 20 });
    expect(host.out.send.map((m) => m.to)).toEqual(['b', 'c']);
    expect(host.relayed('b')[0]).toHaveLength(STATE_BYTES + 1);
    expect(host.relayed('b')[0]!.at(-1)).toBe(0);
    expect(host.out.changed).toBe(false);
    host.now += 100;
    host.state('a', { s: grid.s + 500, speed: 20 });
    expect(host.out.send).toEqual([]);
  });

  it('ignores states in the lobby', () => {
    const host = new Host();
    host.create('a');
    host.join('b');
    host.state('a', {});
    expect(host.out.send).toEqual([]);
    expect(host.error('a')).toBeUndefined();
  });

  it('does not classify a player whose states are refused again and again', () => {
    const host = started();
    host.wait(ROOM.countdown);
    for (let i = 0; i < CHECKS.strikes; i++) {
      host.now += 100;
      host.state('a', { s: 900 });
    }
    expect(host.view().players[0]!.out).toBe('unclassified');
    host.race({ b: 100 });
    expect(host.view()).toMatchObject({ phase: 'results' });
    expect(host.view().results).toMatchObject([{ name: 'b', place: 1, status: 'finished' }, { name: 'a', place: null, time: null, status: 'unclassified' }]);
  });

  it('forgets refused states while honest ones keep coming', () => {
    const host = started();
    host.wait(ROOM.countdown);
    let s = track.gridSlot(0).s;
    const spell = () => {
      for (let i = 0; i < CHECKS.strikes - 1; i++) {
        host.now += 50;
        host.state('a', { s: 900 });
      }
    };
    for (let lap = 0; lap < 3; lap++) {
      spell();
      for (let i = 0; i < CHECKS.strikes / CHECKS.forgive; i++) {
        host.now += 50;
        host.state('a', { s: (s += 0.5), speed: 10 });
      }
    }
    expect(host.view().players[0]!.out).toBeNull();
    // Without honest ones in between they add up.
    spell();
    expect(host.view().players[0]!.out).toBeNull();
    host.now += 50;
    host.state('a', { s: 900 });
    expect(host.view().players[0]!.out).toBe('unclassified');
  });

  it('times the line itself, from the positions and times of the samples', () => {
    const host = started();
    host.race({ a: 80, b: 100 });
    const results = host.view().results!;
    expect(results.map((r) => [r.name, r.place, r.status])).toEqual([['b', 1, 'finished'], ['a', 2, 'finished']]);
    // The grid slots are 8 and 16 m behind the line.
    expect(results[0]!.time).toBeCloseTo(((track.length + 16) / 100) * 1000, -1);
    expect(results[1]!.time).toBeCloseTo(((track.length + 8) / 80) * 1000, -1);
  });

  it.each([[10, 7], [20, 7], [10, 60], [20, 60]])('takes all that a stalled line delivers at once: %i states a second, %i s', (rate, seconds) => {
    const host = started();
    host.wait(ROOM.countdown);
    const start = host.t;
    const grid = track.gridSlot(0);
    host.now += seconds * 1000;
    for (let i = 1; i <= rate * seconds; i++) {
      host.state('a', { time: start + (i * 1000) / rate, s: grid.s + (i * 10) / rate, speed: 10 });
      if (i % (5 * rate) === 0) host.send('a', { t: 'ping', at: i });
    }
    expect(host.error('a')).toBeUndefined();
    expect(host.view().players[0]!.out).toBeNull();
    // The newest of them has reached the other player.
    expect(host.relayed('b').length).toBeGreaterThanOrEqual(rate * Math.min(seconds, 9));
  });

  it('lets the sample decide and not the arrival', () => {
    const host = started();
    const line = track.length;
    host.wait(ROOM.countdown);
    const start = host.t;
    // Both drive to 3 m before the line, b a little behind.
    host.race({ a: 100, b: 99 }, (seconds) => seconds > 15.9);
    host.now = host.room.save()!.created + start + 17_000;
    // a crosses at 16.3 s and its message is here first; b crossed at 16.2 s on a slower line.
    host.state('a', { s: line + 1, time: start + 16_300, speed: 100 });
    host.state('b', { s: line + 1, time: start + 16_200, speed: 99 });
    expect(host.view().results!.map((r) => r.name)).toEqual(['b', 'a']);
  });

  it('takes no finish time from long before it arrived', () => {
    const host = started();
    host.wait(ROOM.countdown);
    const start = host.t;
    const grid = track.gridSlot(0);
    // Every state arrives nine seconds after the time it claims.
    host.now += 9000;
    for (let ms = 100; host.view().players[0]!.finish === null; ms += 100) {
      host.now += 100;
      host.state('a', { s: grid.s + ms / 10, speed: 100, time: start + ms });
    }
    expect(host.view().players[0]!.finish).toBeGreaterThanOrEqual(host.t - start - ROOM.backdate);
  });

  it('ends two minutes after the winner', () => {
    const host = started();
    host.race({ a: 100 });
    expect(host.view().phase).not.toBe('results');
    expect(host.out.deadline).toBeLessThanOrEqual(host.now + ROOM.afterWinner);
    host.wait(ROOM.afterWinner);
    expect(host.view().results).toMatchObject([{ name: 'a', status: 'finished' }, { name: 'b', status: 'dnf', time: null, place: 2 }]);
  });

  it('ends a race that nobody finishes', () => {
    const host = started();
    host.wait(ROOM.countdown + ROOM.shortest - 10);
    expect(host.room.save()!.phase).toBe('race');
    host.wait(10);
    expect(host.view().phase).toBe('results');
    expect(host.view().results!.every((r) => r.status === 'dnf')).toBe(true);
  });

  it('goes back to the lobby when somebody leaves a countdown of two', () => {
    const host = started();
    host.send('b', { t: 'leave' });
    expect(host.view()).toMatchObject({ phase: 'lobby', start: null });
    expect(host.view().players).toHaveLength(1);
    expect(host.view().players[0]!.ready).toBe(false);
  });

  it('counts a player who leaves as not finished', () => {
    const host = started();
    host.wait(ROOM.countdown + 100);
    host.send('b', { t: 'leave' });
    expect(host.view().players[1]).toMatchObject({ out: 'left', online: false });
    host.race({ a: 100 });
    expect(host.view().results).toMatchObject([{ name: 'a', status: 'finished' }, { name: 'b', status: 'dnf' }]);
    expect(host.view().players).toHaveLength(1);
  });

  it('keeps the place of a lost connection for a while', () => {
    const host = started();
    host.wait(ROOM.countdown);
    host.now += 1000;
    const grid = track.gridSlot(1);
    host.state('b', { s: grid.s + 5, speed: 10 });
    host.state('a', { speed: 1 });
    host.drop('b');
    expect(host.view().players[1]).toMatchObject({ online: false, out: null });
    host.wait(ROOM.grace - 10);
    host.connect('b2');
    host.send('b2', { t: 'resume', v: PROTOCOL_VERSION, token: host.token('b') });
    const welcome = host.last('b2', 'welcome')!;
    expect(welcome).toMatchObject({ slot: 1, you: { s: expect.closeTo(grid.s + 5, 2), x: grid.x } });
    expect(host.view().players[1]!.online).toBe(true);
    // The other car as last seen.
    expect(host.relayed('b2').map((bytes) => bytes.at(-1))).toEqual([0]);
  });

  it('still knows where the lost were after sleeping', () => {
    const host = started('c', 'd');
    host.wait(ROOM.countdown);
    host.now += 1000;
    for (const [id, metres] of [['b', 4], ['c', 30], ['d', 24]] as const) host.state(id, { s: track.gridSlot(host.gridOf(id)).s + metres + 30, speed: 30 });
    const where = track.gridSlot(host.gridOf('b')).s + 34;
    host.send('d', { t: 'leave' });
    host.drop('c');
    host.drop('b');
    host.room = new Room({ random: random(2), record: JSON.parse(JSON.stringify(host.room.save())), attached: [['a', host.room.attachment('a')!]] });
    host.connect('b2');
    host.send('b2', { t: 'resume', v: PROTOCOL_VERSION, token: host.token('b') });
    expect(host.last('b2', 'welcome')!.you!.s).toBeCloseTo(where, 2);
    host.wait(ROOM.shortest + ROOM.countdown);
    // Nobody finished: the one who came furthest is first.
    const slots = host.view().results!.map((r) => r.name);
    expect(slots).toEqual(['c', 'd', 'b', 'a']);
  });

  it('gives up on a connection that does not come back', () => {
    const host = started();
    host.wait(ROOM.countdown);
    host.drop('b');
    host.wait(ROOM.grace);
    expect(host.view().players[1]).toMatchObject({ out: 'left' });
    host.connect('b2');
    host.send('b2', { t: 'resume', v: PROTOCOL_VERSION, token: host.token('b') });
    expect(host.error('b2')).toBe('token');
  });

  it('moves a player to the newest connection', () => {
    const host = started();
    host.connect('a2');
    host.send('a2', { t: 'resume', v: PROTOCOL_VERSION, token: host.token('a') });
    expect(host.error('a')).toBe('replaced');
    expect(host.closed).toContain('a');
    expect(host.view('a2').players.map((p) => p.online)).toEqual([true, true]);
  });

  it('turns the grid round for the rematch, with newcomers behind', () => {
    const host = started('c');
    host.wait(ROOM.countdown);
    host.race({ a: 110, c: 90, b: 70 });
    expect(host.view().results!.map((r) => r.name)).toEqual(['a', 'c', 'b']);
    host.send('b', { t: 'rematch' });
    expect(host.view()).toMatchObject({ phase: 'lobby', results: null });
    expect(host.view().players.map((p) => [p.ready, p.finish])).toEqual([[false, null], [false, null], [false, null]]);
    host.join('d');
    host.ready('a', 'b', 'c', 'd');
    expect(Object.fromEntries(host.view().players.map((p) => [p.name, p.grid]))).toEqual({ b: 0, c: 1, a: 2, d: 3 });
  });
});

describe('Keeping the room cheap', () => {
  it('closes a connection that does not say who it is, when something else happens', () => {
    const host = new Host();
    host.create('a');
    const { deadline } = host.out;
    host.connect('x');
    expect(host.out.deadline).toBe(deadline);
    host.now += ROOM.join;
    host.send('a', { t: 'ping', at: 1 });
    expect(host.error('x')).toBe('idle');
  });

  it('asks for no alarm while nobody has made the room', () => {
    const host = new Host();
    for (let i = 0; i < ROOM.connections; i++) expect(host.connect(`x${i}`).deadline).toBeNull();
    expect([host.writes, host.alarms]).toEqual([0, 0]);
  });

  it('closes silent sockets before it handles what comes next, so that they keep nobody out', () => {
    const host = new Host();
    for (let i = 0; i < ROOM.connections; i++) host.connect(`x${i}`);
    host.now += ROOM.join;
    // Asleep in between, as a host with nothing to do may be.
    host.room = new Room({ random: random(2), attached: Array.from({ length: ROOM.connections }, (_, i) => [`x${i}`, host.room.attachment(`x${i}`)!] as const) });
    host.create('a');
    for (let i = 0; i < ROOM.connections; i++) expect(host.error(`x${i}`)).toBe('idle');
    expect(host.error('a')).toBeUndefined();
    expect(host.view().players).toHaveLength(1);
  });

  it('admits a create only if it would make the room, so that nothing is asked for one that will not', () => {
    const create = JSON.stringify({ t: 'create', v: PROTOCOL_VERSION, name: 'a', car: car(), settings: SETTINGS });
    const host = new Host();
    host.connect('late');
    host.connect('flood');
    for (let i = 0; i < ROOM.burst; i++) host.send('flood', { t: 'ping', at: i });
    expect(host.room.admits('flood', host.now)).toBe(false);
    expect(host.room.admits('nobody', host.now)).toBe(false);
    host.now += ROOM.join - 1;
    expect(host.room.admits('late', host.now)).toBe(true);
    host.now += 1;
    expect(host.room.admits('late', host.now)).toBe(false);
    host.send('late', create);
    expect(host.error('late')).toBe('idle');
    expect(host.room.save()).toBeNull();

    host.connect('a');
    expect(host.room.admits('a', host.now)).toBe(true);
    host.send('a', create);
    expect(host.room.save()).not.toBeNull();
    host.connect('b');
    expect(host.room.admits('b', host.now)).toBe(false);
  });

  /** A minute of a client doing its worst: what it costs in stored rows. */
  function abuse(act: (host: Host, i: number) => void) {
    const host = new Host();
    host.create('a');
    host.join('b');
    const before = [host.writes, host.alarms] as const;
    for (let i = 0; i < 600; i++) {
      host.now += 100;
      act(host, i);
    }
    return { host, writes: host.writes - before[0], alarms: host.alarms - before[1] };
  }

  it('writes nothing for sockets that never join, and still counts them', () => {
    const { host, writes, alarms } = abuse((h, i) => {
      h.connect(`x${i}`);
      h.send(`x${i}`, { t: 'ping', at: i });
      h.drop(`x${i}`);
    });
    expect([writes, alarms]).toEqual([0, 0]);
    expect(host.room.unreported()).toEqual({ connections: 602, messages: 602 });
  });

  it.each([
    ['the same message again', (h: Host) => h.send('a', { t: 'ready', ready: false })],
    ['the same car again', (h: Host) => h.send('a', { t: 'car', name: 'a', car: car() })],
    ['the same settings again', (h: Host) => h.send('a', { t: 'settings', settings: SETTINGS })],
  ] as const)('writes nothing for %s', (_, act) => {
    const { writes, alarms } = abuse((h) => act(h));
    expect([writes, alarms]).toEqual([0, 0]);
  });

  it.each([
    ['cars', (h: Host, i: number) => h.send('b', { t: 'car', name: `b${i}`, car: car() })],
    ['ready and not', (h: Host, i: number) => h.send('b', { t: 'ready', ready: i % 2 === 0 })],
    ['settings', (h: Host, i: number) => h.send('a', { t: 'settings', settings: { ...SETTINGS, laps: 1 + (i % 2) } })],
    ['leaving and joining', (h: Host, i: number) => (h.send(`b${i - 1}`, { t: 'leave' }), h.join(`b${i}`))],
    ['reconnecting', (h: Host, i: number) => {
      const token = h.token('b');
      h.drop(i === 0 ? 'b' : `r${i - 1}`);
      h.connect(`r${i}`);
      h.send(`r${i}`, { t: 'resume', v: PROTOCOL_VERSION, token });
    }],
  ] as const)('allows about thirty lobby changes a minute: %s', (name, act) => {
    const { writes, alarms } = abuse((h, i) => {
      // A refused resume leaves no token behind to try again with.
      if (name !== 'reconnecting' || !h.closed.has(`r${i - 1}`)) act(h, i);
    });
    // Thirty at once and thirty more over the minute, and each may be followed by a leave or a disconnect.
    expect(writes).toBeLessThanOrEqual(4 * ROOM.changes);
    expect(alarms).toBeLessThanOrEqual(4 * ROOM.changes);
  });

  it('takes changes again once the minute has passed', () => {
    const { host } = abuse((h, i) => h.send('b', { t: 'ready', ready: i % 2 === 0 }));
    host.now += 60_000;
    host.send('b', { t: 'car', name: 'Bee', car: car() });
    expect(host.view().players[1]!.name).toBe('Bee');
    expect(host.closed.size).toBe(0);
  });

  it('asks for the alarm in whole milliseconds, and is done when it rings a little early', () => {
    const host = new Host();
    host.now += 0.4;
    host.create('a', { laps: 5 });
    host.join('b');
    host.ready('a', 'b');
    host.wait(ROOM.countdown);
    const deadline = host.out.deadline!;
    expect(Number.isInteger(deadline)).toBe(true);
    host.wait(deadline - 1000 - host.now);
    expect(host.out.deadline).toBe(deadline);
    host.wait(deadline - 1 - host.now);
    expect(host.view().phase).toBe('results');
    expect(host.out.deadline).toBeGreaterThan(deadline);
  });

  it('closes when it stays empty', () => {
    const host = new Host();
    host.create('a');
    host.drop('a');
    host.wait(ROOM.grace);
    expect(host.room.closed).toBe(false);
    host.wait(ROOM.empty - ROOM.grace);
    expect(host.room.closed).toBe(true);
    expect(host.room.save()).toBeNull();
    expect(host.out.deadline).toBeNull();
  });

  it.each([
    ['idle', ROOM.idle],
    ['closed', ROOM.lifetime],
  ] as const)('ends a room that idles or grows old: %s', (reason, after) => {
    const host = new Host();
    host.create('a');
    if (reason === 'idle') {
      expect(host.out.deadline).toBe(host.now + after);
      host.wait(after - 10);
      expect(host.room.closed).toBe(false);
      host.wait(10);
    } else {
      // Kept busy all along.
      for (let i = 0; i * (ROOM.idle / 2) < after; i++) {
        host.wait(ROOM.idle / 2);
        if (!host.room.closed) host.send('a', { t: 'ready', ready: i % 2 === 0 });
      }
    }
    expect(host.room.closed).toBe(true);
    expect(host.error('a')).toBe(reason);
  });

  it('can be ended for the daily budget', () => {
    const host = started();
    host.take(host.room.shutdown('limit', host.now));
    expect([host.error('a'), host.error('b')]).toEqual(['limit', 'limit']);
    host.connect('c');
    expect(host.error('c')).toBe('closed');
  });

  it('counts incoming messages and connections until they are handed over', () => {
    const host = started();
    for (let i = 0; i < 5; i++) host.send('a', { t: 'ping', at: i });
    host.drop('b');
    expect(host.room.unreported()).toEqual({ connections: 2, messages: 9 });
    expect(host.room.takeUsage()).toEqual({ connections: 2, messages: 9 });
    expect(host.room.takeUsage()).toEqual({ connections: 0, messages: 0 });
    host.send('a', { t: 'leave' });
    host.wait(ROOM.lifetime);
    expect(host.room.takeUsage()).toEqual({ connections: 0, messages: 1 });
  });

  it('changes what is stored on transitions only, and keeps it small', () => {
    const host = new Host();
    host.create('p0', { laps: 20 });
    for (let i = 1; i < MAX_PLAYERS; i++) host.join(`p${i}`);
    for (let i = 0; i < MAX_PLAYERS; i++) host.ready(`p${i}`);
    host.wait(ROOM.countdown);
    const saved = host.room.save()!;
    const { deadline } = host.out;
    for (let i = 1; i <= 100; i++) {
      host.now += 50;
      const grid = track.gridSlot(0);
      expect(host.state('p0', { s: grid.s + i, speed: 20 }).changed).toBe(false);
      expect(host.send('p0', { t: 'ping', at: i }).changed).toBe(false);
      expect(host.out.deadline).toBe(deadline);
    }
    const after = host.room.save()!;
    expect({ ...after, usage: saved.usage }).toEqual(saved);
    expect(JSON.stringify(after).length).toBeLessThan(8000);
    expect(JSON.stringify(host.room.attachment('p0')).length).toBeLessThan(300);
  });

  it('sleeps and wakes with its connections open', () => {
    const host = started();
    host.wait(ROOM.countdown);
    host.now += 1000;
    host.state('a', { s: track.gridSlot(0).s + 10, speed: 20 });
    const wake = () => {
      const attached = ['a', 'b'].map((id) => [id, host.room.attachment(id)!] as const);
      host.room = new Room({ random: random(2), record: JSON.parse(JSON.stringify(host.room.save())), attached: JSON.parse(JSON.stringify(attached)) });
    };
    wake();
    expect(host.room.unreported()).toEqual({ connections: 2, messages: 5 });
    host.now += 100;
    host.state('a', { s: track.gridSlot(0).s + 500, speed: 20 });
    expect(host.out.send).toEqual([]);
    host.state('a', { s: track.gridSlot(0).s + 12, speed: 20 });
    expect(host.out.send.map((m) => m.to)).toEqual(['b']);
  });

  it('tells those still there who was lost while it slept', () => {
    const host = started();
    host.wait(ROOM.countdown);
    host.room = new Room({ random: random(2), record: host.room.save(), attached: [['a', host.room.attachment('a')!]] });
    host.wait(10);
    expect(host.view('a').players.map((p) => p.online)).toEqual([true, false]);
  });

  it('gives a seat only to the socket that was given it last, whatever old attachments say', () => {
    const host = new Host();
    host.create('a');
    host.join('b');
    const old = { a: host.room.attachment('a')!, b: host.room.attachment('b')! };
    // b leaves and c takes the slot; a comes back on another socket.
    host.send('b', { t: 'leave' });
    host.join('c');
    host.connect('a2');
    host.send('a2', { t: 'resume', v: PROTOCOL_VERSION, token: host.token('a') });
    const attached = [['a', old.a], ['b', old.b], ['a2', host.room.attachment('a2')!], ['c', host.room.attachment('c')!]] as const;
    host.room = new Room({ random: random(2), record: host.room.save(), attached });
    host.send('b', { t: 'ready', ready: true });
    expect(host.error('b')).toBeDefined();
    expect(host.view('c').players.map((p) => p.ready)).toEqual([false, false]);
    host.drop('a2');
    expect(host.view('c').players.map((p) => p.online)).toEqual([false, true]);
  });

  it('is restored after a restart that lost its connections', () => {
    const host = started();
    host.wait(ROOM.countdown);
    host.now += 1000;
    host.state('a', { speed: 1 });
    const token = host.token('a');
    const at = host.t;
    host.room = new Room({ random: random(2), record: host.room.save() });
    host.now += 2000;
    host.connect('a2');
    host.send('a2', { t: 'resume', v: PROTOCOL_VERSION, token });
    expect(host.last('a2', 'welcome')).toMatchObject({ slot: 0, now: at + 2000, you: null });
    expect(host.view('a2').players.map((p) => p.online)).toEqual([true, false]);
    // The car is measured from the grid again: two seconds of driving is believed, a lap is not.
    const grid = track.gridSlot(0);
    host.state('a2', { s: grid.s + track.length, speed: 20 });
    host.state('a2', { s: grid.s + 60, speed: 30 });
    host.connect('b2');
    host.send('b2', { t: 'resume', v: PROTOCOL_VERSION, token: host.token('b') });
    expect(host.relayed('b2')).toHaveLength(1);
  });
});
