/**
 * One private race room as a state machine. It has no connections, timers or clock of its own. What has to last is in
 * save(), which changes only on transitions, never with a car state; what belongs to one connection is in attachment(),
 * under 2 KB, for a host that sleeps while its sockets stay open.
 *
 * Duties of the host:
 * - Call connect, message, disconnect and alarm with its clock in ms. Send `send`, then close `close`.
 * - What a new room costs elsewhere is asked for only when admits() says that the `create` will make it, and the
 *   message is then handled with the same `now`.
 * - After every message, keep the sender's attachment(id) with its socket. Store save() when `changed`. A room that is
 *   `closed` is deleted from storage and thrown away.
 * - Set the alarm to `deadline` when storage.getAlarm() says there is none or a later one, and leave it alone otherwise:
 *   alarm() may come early, and then gives the deadline anew. After every alarm() ask getAlarm() again: a remembered
 *   value would lose an alarm that rang early.
 * - A room that nobody has made has no deadline. Its silent connections are closed when something next happens, before
 *   that is handled, so they can sleep and do not keep others out.
 * - On waking, pass the stored record and the attachments of OPEN sockets only. Close sockets that have none.
 * - After takeUsage(), keep every socket's attachment again and store save().
 */
import { loadTrack } from '../src/core/tracks';
import type { VehicleConfig } from '../src/core/vehicleConfig';
import {
  MAX_MESSAGE, PROTOCOL_VERSION, STATE_RATE, parseClientMessage,
  type ClientMessage, type PlayerView, type RaceSettings, type Reason, type Result, type RoomView, type ServerMessage,
} from '../src/net/protocol';
import { RELAY_BYTES, STATE_BYTES, carState, decodeState } from '../src/net/state';
import { CHECKS, checkState, newCheck, type Check } from './checks';

export const ROOM = {
  countdown: 5000,
  /** How long a lost connection keeps its place. */
  grace: 60_000,
  /** A ready player not heard from for this long is taken for gone, and the race waits. Browsers ping every 20 s. */
  silent: 45_000,
  /** How long a connection may take to say who it is. */
  join: 10_000,
  empty: 120_000,
  idle: 600_000,
  lifetime: 7_200_000,
  afterWinner: 120_000,
  /** The most by which a finish time may lie before the arrival of the state that shows it, ms. */
  backdate: 2500,
  /** A race ends at the latest when everybody at this speed, m/s, would have finished, within these times. */
  slowest: 15,
  shortest: 180_000,
  longest: 2_700_000,
  /** Messages a second that one connection may keep up, and at once: a line that stalled for a minute. */
  rate: 30,
  burst: 1500,
  /** Changes to who sits where and how, which are stored: so many a minute for the whole room. */
  changes: 30,
  connections: 16,
  /** An alarm may ring this much before its time, ms. */
  early: 5,
} as const;

interface Seat {
  readonly slot: number;
  /** Counts the joins: the grid of the first race, and who is host. */
  readonly order: number;
  /** Which welcome gave the seat its connection. */
  link: number;
  /** Empty once the player has left for good. */
  token: string;
  name: string;
  car: VehicleConfig;
  ready: boolean;
  online: boolean;
  /** Room time since which the player is gone. */
  away: number | null;
  grid: number;
  finish: number | null;
  out: PlayerView['out'];
  /** Where the car was when its player was lost, for coming back and for the ranking. */
  last: Pick<Check, 'time' | 's' | 'x'> | null;
}

export interface Usage {
  messages: number;
  connections: number;
}

export interface RoomRecord {
  version: 1;
  /** The host's clock when the room was opened; room time counts from here. */
  created: number;
  seed: number;
  settings: RaceSettings;
  phase: 'lobby' | 'race' | 'results';
  start: number;
  firstFinish: number | null;
  seats: Seat[];
  results: Result[] | null;
  /** Join numbers in the last finish order. */
  last: number[];
  joins: number;
  links: number;
  /** Room time of the last change in the lobby or the results. */
  activity: number;
  emptySince: number | null;
  /** Counted and not yet reported, from connections that are gone. */
  usage: Usage;
  /** Lobby changes left, and the room time at which that was so. */
  budget: number;
  spent: number;
}

export interface Attachment extends Usage {
  slot: number | null;
  /** Seat.link when the seat was given to this connection. */
  link: number;
  /** On the host's clock: a room that nobody has made has no other that lasts. */
  opened: number;
  tokens: number;
  at: number;
  check: Check | null;
}

export interface Output {
  send: { to: string; data: string | Uint8Array }[];
  close: string[];
  /** When to call alarm() next, on the host's clock. */
  deadline: number | null;
  /** save() has something new. */
  changed: boolean;
}

export interface RoomOptions {
  /** Unsigned 32-bit numbers that nobody can guess. */
  random: () => number;
  stateRate?: number;
  record?: RoomRecord | null;
  /** Connections that are still open, with their last attachment. */
  attached?: Iterable<readonly [id: string, attachment: Attachment]>;
}

/** Both are parsed, so their keys are in the same order. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class Room {
  readonly stateRate: number;
  /** True once the room is over: the host deletes what it stored. */
  closed = false;
  private readonly random: () => number;
  private record: RoomRecord | null;
  private readonly peers = new Map<string, Attachment>();
  private readonly checks = new Map<number, Check>();
  /** Last relayed state per slot, for someone who comes back. */
  private readonly latest = new Map<number, Uint8Array>();
  /** Counts that have no record to go to. */
  private readonly loose: Usage = { messages: 0, connections: 0 };
  private readonly state = carState();
  private restored: boolean;
  /** The host's clock at room time 0, and the room time of the event in hand. */
  private epoch: number | null;
  private t = 0;
  private out: Output = { send: [], close: [], deadline: null, changed: false };

  constructor({ random, stateRate = STATE_RATE.standard, record = null, attached = [] }: RoomOptions) {
    this.random = random;
    this.stateRate = Math.min(STATE_RATE.max, Math.max(STATE_RATE.min, Math.round(stateRate) || STATE_RATE.standard));
    this.record = record && structuredClone(record);
    this.restored = record !== null;
    this.epoch = record?.created ?? null;
    for (const [id, attachment] of attached) {
      const peer = structuredClone(attachment);
      // A socket that was replaced, or whose seat is now somebody else's, has none.
      if (peer.slot !== null && record?.seats.find((seat) => seat.slot === peer.slot)?.link !== peer.link) peer.slot = null;
      this.peers.set(id, peer);
      // An attachment that was last written before this race began is of no use.
      const racing = record?.phase === 'race' && peer.check !== null && peer.check.time >= record.start - ROOM.countdown;
      if (peer.slot !== null && racing) this.checks.set(peer.slot, peer.check!);
    }
  }

  save(): RoomRecord | null {
    return this.closed ? null : this.record && structuredClone(this.record);
  }

  attachment(id: string): Attachment | null {
    const peer = this.peers.get(id);
    if (!peer) return null;
    return { ...peer, check: peer.slot === null ? null : (this.checks.get(peer.slot) ?? null) };
  }

  /** Messages and connections counted and not yet handed to the daily budget. */
  unreported(): Usage {
    const sum = { ...this.loose };
    for (const from of [this.record?.usage, ...this.peers.values()]) {
      sum.messages += from?.messages ?? 0;
      sum.connections += from?.connections ?? 0;
    }
    return sum;
  }

  /**
   * Hands over the counts and starts again. The host then stores save() and the attachments; counts restored from
   * before that are reported twice, which errs on the safe side.
   */
  takeUsage(): Usage {
    const sum = this.unreported();
    for (const from of [this.loose, this.record?.usage, ...this.peers.values()]) {
      if (from) from.messages = from.connections = 0;
    }
    return sum;
  }

  /** Whether a `create` from this connection, handled at this `now`, would make the room. Changes nothing. */
  admits(id: string, now: number): boolean {
    const peer = this.peers.get(id);
    if (!peer || this.record || this.closed) return false;
    return now < peer.opened + ROOM.join && this.tokens(peer, Math.max(0, now - (this.epoch ?? now))) >= 1;
  }

  connect(id: string, now: number): Output {
    return this.handle(now, (t) => {
      const peer: Attachment = { slot: null, link: 0, opened: now, tokens: ROOM.burst, at: t, check: null, messages: 0, connections: 1 };
      this.peers.set(id, peer);
      if (this.closed) this.refuse(id, 'closed');
      else if (this.peers.size > ROOM.connections) this.refuse(id, 'full');
    });
  }

  message(id: string, data: string | ArrayBuffer | Uint8Array, now: number): Output {
    return this.handle(now, (t) => {
      const peer = this.peers.get(id);
      if (!peer) {
        this.loose.messages++;
        return;
      }
      peer.messages++;
      peer.tokens = this.tokens(peer, t);
      peer.at = t;
      if (peer.tokens < 1) return this.refuse(id, 'rate');
      peer.tokens--;
      if (typeof data !== 'string') return this.carMoved(id, peer, data instanceof Uint8Array ? data : new Uint8Array(data), t);
      const message = data.length <= MAX_MESSAGE ? parseClientMessage(data) : null;
      if (message === 'version') this.refuse(id, 'version');
      else if (!message) this.refuse(id, 'bad-message');
      else this.told(id, peer, message, t);
    });
  }

  disconnect(id: string, now: number): Output {
    return this.handle(now, () => this.drop(id));
  }

  alarm(now: number): Output {
    return this.handle(now + ROOM.early, () => {});
  }

  /** Ends the room for everybody, for example because the daily budget is used up. */
  shutdown(reason: Reason, now: number): Output {
    return this.handle(now, () => this.end(reason));
  }

  private handle(now: number, event: (t: number) => void): Output {
    this.out = { send: [], close: [], deadline: null, changed: false };
    // Until somebody creates the room, its clock starts with whoever is first at the door.
    if (!this.record && this.peers.size === 0) this.epoch = null;
    this.epoch ??= now;
    const t = (this.t = Math.max(0, now - this.epoch));
    if (!this.closed) this.advance(t);
    event(t);
    if (!this.closed) this.advance(t);
    this.out.deadline = this.closed ? null : this.deadline();
    return this.out;
  }

  /** Everything that is due by now. */
  private advance(t: number): void {
    for (const [id, peer] of this.peers) if (peer.slot === null && this.epoch! + t >= peer.opened + ROOM.join) this.refuse(id, 'idle');
    const room = this.record;
    if (!room) return;
    if (this.restored) {
      this.restored = false;
      const lost = room.seats.filter((seat) => seat.online && this.peerOf(seat.slot) === null);
      for (const seat of lost) this.gone(seat, t);
      if (lost.length > 0) this.tell();
    }
    if (t >= ROOM.lifetime) return this.end('closed');
    for (const seat of [...room.seats]) if (seat.away !== null && t >= seat.away + ROOM.grace) this.leave(seat, t);
    if (room.phase === 'race') {
      const done = room.seats.every((seat) => seat.finish !== null || seat.out !== null);
      if (done || t >= this.raceEnd(room)) this.finishRace(t);
    }
    if (room.emptySince !== null && t >= room.emptySince + ROOM.empty) this.end('closed');
    else if (room.phase !== 'race' && t >= room.activity + ROOM.idle) this.end('idle');
  }

  /**
   * Moves only when the room changes. Silent sockets are closed whenever something else happens; a room that nobody has
   * made stores nothing and asks for no alarm.
   */
  private deadline(): number | null {
    const room = this.record;
    if (!room) return null;
    let next: number = Math.min(ROOM.lifetime, room.phase === 'race' ? this.raceEnd(room) : room.activity + ROOM.idle);
    if (room.emptySince !== null) next = Math.min(next, room.emptySince + ROOM.empty);
    for (const seat of room.seats) if (seat.away !== null) next = Math.min(next, seat.away + ROOM.grace);
    return Math.ceil(this.epoch! + next);
  }

  /** Messages a connection may still send at room time t. */
  private tokens(peer: Attachment, t: number): number {
    return Math.min(ROOM.burst, peer.tokens + (Math.max(0, t - peer.at) * ROOM.rate) / 1000);
  }

  /** Takes one lobby change out of the room's budget, if there is one. */
  private spend(t: number): boolean {
    const room = this.record!;
    const left = Math.min(ROOM.changes, room.budget + ((t - room.spent) * ROOM.changes) / 60_000);
    if (left < 1) return false;
    room.budget = left - 1;
    room.spent = t;
    return true;
  }

  private raceEnd(room: RoomRecord): number {
    const metres = room.settings.laps * loadTrack(room.settings.track).length;
    const longest = room.start + Math.min(ROOM.longest, Math.max(ROOM.shortest, (metres / ROOM.slowest) * 1000));
    return room.firstFinish === null ? longest : Math.min(longest, room.firstFinish + ROOM.afterWinner);
  }

  private say(to: string, message: ServerMessage): void {
    this.out.send.push({ to, data: JSON.stringify(message) });
  }

  private refuse(id: string, code: Reason): void {
    this.say(id, { t: 'error', code });
    this.out.close.push(id);
    this.drop(id);
  }

  private drop(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    // Counted in memory, and stored with the next real change: a socket that never joins must not cost a write.
    const usage = this.record?.usage ?? this.loose;
    usage.messages += peer.messages;
    usage.connections += peer.connections;
    const room = this.record;
    if (!room || peer.slot === null || this.peerOf(peer.slot) !== null) return;
    const seat = room.seats.find((s) => s.slot === peer.slot);
    if (seat?.token) {
      this.gone(seat, this.t);
      this.tell();
    }
  }

  /** Writes a car's last position into its seat; during a race only, and with a change that is stored anyway. */
  private keep(seat: Seat): void {
    const check = this.checks.get(seat.slot);
    if (this.record!.phase === 'race' && check && check.time >= 0) seat.last = { time: check.time, s: check.s, x: check.x };
  }

  /** What is remembered of a car, from its seat if the room has slept. */
  private checkOf(seat: Seat): Check | undefined {
    let check = this.checks.get(seat.slot);
    if (!check && seat.last) this.checks.set(seat.slot, (check = { ...newCheck(), ...seat.last }));
    return check;
  }

  private gone(seat: Seat, t: number): void {
    const room = this.record!;
    this.keep(seat);
    seat.online = false;
    seat.away = t;
    if (room.phase === 'lobby') seat.ready = false;
    if (!room.seats.some((s) => s.online)) room.emptySince ??= t;
    this.out.changed = true;
  }

  private end(code: Reason): void {
    for (const id of this.peers.keys()) {
      this.say(id, { t: 'error', code });
      this.out.close.push(id);
    }
    for (const peer of this.peers.values()) {
      this.loose.messages += peer.messages;
      this.loose.connections += peer.connections;
    }
    this.loose.messages += this.record?.usage.messages ?? 0;
    this.loose.connections += this.record?.usage.connections ?? 0;
    this.peers.clear();
    this.record = null;
    this.closed = true;
    this.out.changed = true;
  }

  private peerOf(slot: number): string | null {
    for (const [id, peer] of this.peers) if (peer.slot === slot) return id;
    return null;
  }

  private view(): RoomView {
    const room = this.record!;
    const players = [...room.seats]
      .sort((a, b) => a.slot - b.slot)
      .map(({ slot, name, car, ready, online, grid, finish, out }): PlayerView => ({ slot, name, car, ready, online, grid, finish, out }));
    const phase = room.phase !== 'race' ? room.phase : this.t < room.start ? 'countdown' : 'racing';
    const host = room.seats.reduce<Seat | null>((first, seat) => (!first || seat.order < first.order ? seat : first), null)?.slot ?? 0;
    return { phase, settings: room.settings, seed: room.seed, stateRate: this.stateRate, host, start: room.phase === 'lobby' ? null : room.start, players, results: room.results };
  }

  /** The whole room to everybody in it. */
  private tell(): void {
    if (!this.record) return;
    this.out.changed = true;
    const data = JSON.stringify({ t: 'room', room: this.view() } satisfies ServerMessage);
    for (const [id, peer] of this.peers) if (peer.slot !== null) this.out.send.push({ to: id, data });
  }

  private told(id: string, peer: Attachment, message: ClientMessage, t: number): void {
    if (message.t === 'ping') return this.say(id, { t: 'pong', at: message.at, now: t });
    if (message.t === 'create' || message.t === 'join' || message.t === 'resume') {
      if (peer.slot !== null) return this.refuse(id, 'bad-message');
      if (message.t === 'create') return this.create(id, peer, message, t);
      if (!this.record) return this.refuse(id, 'no-room');
      if (message.t === 'resume') return this.resume(id, peer, message.token, t);
      if (this.record.phase === 'race') return this.refuse(id, 'started');
      if (this.record.seats.length >= this.record.settings.max) return this.refuse(id, 'full');
      if (!this.spend(t)) return this.refuse(id, 'rate');
      return this.sit(id, peer, message.name, message.car, t);
    }
    const room = this.record;
    const seat = room?.seats.find((s) => s.slot === peer.slot);
    if (!room || !seat) return this.refuse(id, 'bad-message');
    if (message.t === 'leave') {
      peer.slot = null;
      this.drop(id);
      this.out.close.push(id);
      this.leave(seat, t);
      return;
    }
    // Anything that no longer fits the phase was overtaken on the way, and is ignored.
    if (message.t === 'rematch') {
      if (room.phase === 'results') this.toLobby(t);
      return;
    }
    if (room.phase !== 'lobby') return;
    const nothing =
      message.t === 'ready' ? seat.ready === message.ready
      : message.t === 'car' ? seat.name === message.name && same(seat.car, message.car)
      : seat.slot !== this.view().host || message.settings.max < room.seats.length || same(room.settings, message.settings);
    if (nothing || !this.spend(t)) return;
    if (message.t === 'ready') seat.ready = message.ready;
    else if (message.t === 'car') {
      seat.name = message.name;
      seat.car = message.car;
    } else {
      room.settings = message.settings;
      for (const s of room.seats) s.ready = false;
    }
    room.activity = t;
    this.start(t);
    this.tell();
  }

  private create(id: string, peer: Attachment, message: Extract<ClientMessage, { t: 'create' }>, t: number): void {
    if (this.record) return this.refuse(id, 'taken');
    this.record = {
      version: 1, created: this.epoch!, seed: 1 + (this.random() % 1_000_000), settings: message.settings, phase: 'lobby',
      start: 0, firstFinish: null, seats: [], results: null, last: [], joins: 0, links: 0, activity: t, emptySince: null,
      usage: { messages: 0, connections: 0 }, budget: ROOM.changes, spent: t,
    };
    this.sit(id, peer, message.name, message.car, t);
  }

  private sit(id: string, peer: Attachment, name: string, car: VehicleConfig, t: number): void {
    const room = this.record!;
    let slot = 0;
    while (room.seats.some((s) => s.slot === slot)) slot++;
    const token = Array.from({ length: 4 }, () => (this.random() >>> 0).toString(16).padStart(8, '0')).join('');
    const seat: Seat = { slot, link: 0, order: room.joins++, token, name, car, ready: false, online: true, away: null, grid: room.seats.length, finish: null, out: null, last: null };
    room.seats.push(seat);
    room.activity = t;
    this.checks.delete(slot);
    this.latest.delete(slot);
    this.welcome(id, peer, seat, t);
  }

  private resume(id: string, peer: Attachment, token: string, t: number): void {
    const seat = this.record!.seats.find((s) => s.token === token);
    if (!seat) return this.refuse(id, 'token');
    if (!this.spend(t)) return this.refuse(id, 'rate');
    const other = this.peerOf(seat.slot);
    if (other !== null) {
      this.peers.get(other)!.slot = null;
      this.refuse(other, 'replaced');
    }
    seat.online = true;
    seat.away = null;
    this.welcome(id, peer, seat, t);
  }

  private welcome(id: string, peer: Attachment, seat: Seat, t: number): void {
    peer.slot = seat.slot;
    peer.link = seat.link = ++this.record!.links;
    this.record!.emptySince = null;
    const check = this.checkOf(seat);
    const you = check && check.time >= 0 ? { s: check.s, x: check.x, time: check.time } : null;
    this.say(id, { t: 'welcome', v: PROTOCOL_VERSION, slot: seat.slot, token: seat.token, now: t, stateRate: this.stateRate, you });
    this.tell();
    for (const [slot, data] of this.latest) if (slot !== seat.slot) this.out.send.push({ to: id, data });
  }

  private leave(seat: Seat, t: number): void {
    const room = this.record!;
    seat.online = false;
    seat.away = null;
    this.out.changed = true;
    this.keep(seat);
    if (room.phase === 'race') {
      seat.token = '';
      seat.ready = false;
      if (seat.finish === null) seat.out ??= 'left';
    } else {
      room.seats.splice(room.seats.indexOf(seat), 1);
      this.checks.delete(seat.slot);
      this.latest.delete(seat.slot);
      room.activity = t;
    }
    if (!room.seats.some((s) => s.online)) room.emptySince ??= t;
    // A countdown without a race to start goes back to the lobby.
    if (room.phase === 'race' && t < room.start && room.seats.filter((s) => s.token).length < 2) return this.toLobby(t);
    this.start(t);
    this.tell();
  }

  private toLobby(t: number): void {
    const room = this.record!;
    room.seats = room.seats.filter((s) => s.token);
    for (const seat of room.seats) {
      seat.ready = false;
      seat.finish = seat.out = seat.last = null;
    }
    room.phase = 'lobby';
    room.results = null;
    room.activity = t;
    this.checks.clear();
    this.latest.clear();
    this.tell();
  }

  private start(t: number): void {
    const room = this.record!;
    if (room.phase !== 'lobby' || room.seats.length < 2 || !room.seats.every((s) => s.online && s.ready)) return;
    // A connection can die without closing: no race starts with nobody at one of the wheels.
    const silent = room.seats.filter((seat) => t - this.peers.get(this.peerOf(seat.slot)!)!.at > ROOM.silent);
    if (silent.length > 0) {
      for (const seat of silent) seat.ready = false;
      return;
    }
    room.phase = 'race';
    room.start = t + ROOM.countdown;
    room.firstFinish = null;
    // Join order first; then the last race turned round, with newcomers behind.
    const behind = (seat: Seat) => (room.last.includes(seat.order) ? room.last.length - 1 - room.last.indexOf(seat.order) : room.last.length + seat.order);
    [...room.seats].sort((a, b) => behind(a) - behind(b)).forEach((seat, i) => (seat.grid = i));
    for (const seat of room.seats) seat.last = null;
    this.checks.clear();
    this.latest.clear();
  }

  private carMoved(id: string, peer: Attachment, data: Uint8Array, t: number): void {
    const room = this.record;
    const seat = room?.seats.find((s) => s.slot === peer.slot);
    if (data.length !== STATE_BYTES || !decodeState(data, this.state) || !room || !seat) return this.refuse(id, 'bad-message');
    if (room.phase !== 'race') return;
    const track = loadTrack(room.settings.track);
    let check = this.checkOf(seat);
    if (!check) this.checks.set(seat.slot, (check = newCheck()));
    const { s: fromS, time: fromTime } = check;
    const verdict = checkState(track, this.state, check, { start: room.start, now: t, grid: track.gridSlot(seat.grid) });
    if (verdict === 'bad' && ++check.strikes >= CHECKS.strikes && seat.finish === null && seat.out === null) {
      seat.out = 'unclassified';
      this.tell();
    }
    if (verdict !== 'ok') return;
    const relay = new Uint8Array(RELAY_BYTES);
    relay.set(data);
    relay[STATE_BYTES] = seat.slot;
    this.latest.set(seat.slot, relay);
    for (const [other, { slot }] of this.peers) if (other !== id && slot !== null) this.out.send.push({ to: other, data: relay });

    const line = room.settings.laps * track.length;
    const { s, time } = this.state;
    if (seat.finish !== null || seat.out !== null || s < line || time < room.start) return;
    // The moment of crossing, between the two states on either side of the line.
    const crossed = fromTime >= room.start && fromS < line ? fromTime + ((line - fromS) / (s - fromS)) * (time - fromTime) : time;
    // An older sample could say anything that was possible: states may arrive up to CHECKS.stale late.
    seat.finish = Math.round(Math.max(crossed, t - ROOM.backdate) - room.start);
    room.firstFinish ??= t;
    this.tell();
  }

  private finishRace(t: number): void {
    const room = this.record!;
    const rank = (seat: Seat) => (seat.out === 'unclassified' ? 2 : seat.finish === null ? 1 : 0);
    const driven = (seat: Seat) => this.checkOf(seat)?.s ?? -Infinity;
    const order = [...room.seats].sort((a, b) => rank(a) - rank(b) || (a.finish ?? 0) - (b.finish ?? 0) || driven(b) - driven(a) || a.order - b.order);
    room.results = order.map((seat, i): Result => {
      const status = rank(seat) === 0 ? 'finished' : rank(seat) === 1 ? 'dnf' : 'unclassified';
      return { slot: seat.slot, name: seat.name, place: status === 'unclassified' ? null : i + 1, time: seat.finish, status };
    });
    room.last = order.map((seat) => seat.order);
    room.phase = 'results';
    room.activity = t;
    // Whoever has left keeps a line in the results only.
    room.seats = room.seats.filter((s) => s.token);
    for (const seat of room.seats) seat.ready = false;
    this.tell();
  }
}
