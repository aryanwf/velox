/**
 * A player's way into one room over a real line: makes or joins it, and comes back with the resume token when the line
 * is lost. The game uses `session`, which is a new one after every return, and calls its frame().
 */
import { UNREACHABLE, type Problem } from '../core/online';
import type { VehicleConfig } from '../core/vehicleConfig';
import { roomCode, type RaceSettings } from './protocol';
import { Session, type Greeting, type Transport } from './session';
import { ROOM_SERVER, socketTransport } from './socket';

/** Waits before each try to come back, ms. A try that reaches the server costs a request; the room keeps a seat 60 s. */
export const RETRY = [1000, 3000, 8000, 20_000] as const;
/** Most returns over the life of one link, for a line that keeps dropping. */
const MOST_RETRIES = 12;
/** Codes tried when a new room's is taken. */
const CODES = 3;

export { UNREACHABLE, type Problem };

export interface LinkOptions {
  server?: string;
  open?: (url: string) => Transport;
  now?: () => number;
  /** Unsigned 32-bit numbers that nobody can guess, for room codes. */
  random?: () => number;
}

const secure = () => crypto.getRandomValues(new Uint32Array(1))[0]!;

export class RoomLink {
  session!: Session;
  /** The code of the room, to be told to the others. */
  code: string;
  /** Why this link is over, or null while it is not. */
  problem: Problem | null = null;
  /** Called when `session`, the room in it or `problem` changed. */
  onChange: () => void = () => {};
  private readonly options: Required<LinkOptions>;
  private token: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Tries since the last time the room was there, all returns, and codes tried. */
  private tries = 0;
  private returns = 0;
  private codes = 1;

  static create(name: string, car: VehicleConfig, settings: RaceSettings, options: LinkOptions = {}): RoomLink {
    return new RoomLink(roomCode(options.random ?? secure), { kind: 'create', name, car, settings }, options);
  }

  /** `code` as parseRoomCode() gives it. */
  static join(code: string, name: string, car: VehicleConfig, options: LinkOptions = {}): RoomLink {
    return new RoomLink(code, { kind: 'join', name, car }, options);
  }

  /** Takes back the seat that `token` stands for, as after the page was loaded anew. */
  static resume(code: string, token: string, options: LinkOptions = {}): RoomLink {
    const link = new RoomLink(code, { kind: 'resume', token }, options);
    link.token = token;
    return link;
  }

  private constructor(code: string, greeting: Greeting, options: LinkOptions) {
    this.code = code;
    this.options = { server: ROOM_SERVER, open: socketTransport, now: () => performance.now(), random: secure, ...options };
    this.connect(greeting);
  }

  /** True while a lost line is being got back. */
  get reconnecting(): boolean {
    return !this.problem && this.token !== null && (this.session.phase === 'closed' || this.session.phase === 'joining');
  }

  leave(): void {
    const { timer, token } = this;
    this.timer = this.token = null;
    if (timer !== null) {
      clearTimeout(timer);
      // Between two tries there is no line: one is opened to give the seat back.
      if (token !== null) this.connect({ kind: 'resume', token });
    }
    if (!this.session.error) return this.session.leave();
    if (this.problem) return;
    this.problem = 'closed';
    this.onChange();
  }

  private connect(greeting: Greeting): void {
    const { open, server, now } = this.options;
    const session = new Session(open(server + this.code), greeting, now);
    this.session = session;
    session.onChange = () => {
      if (session === this.session) this.changed(greeting);
    };
  }

  private changed(greeting: Greeting): void {
    const { error, token, room } = this.session;
    if (!error) {
      if (token) this.token = token;
      if (room) this.tries = 0;
    } else if (error === 'taken' && greeting.kind === 'create' && this.codes < CODES) {
      this.codes++;
      this.code = roomCode(this.options.random);
      this.connect(greeting);
    } else if (error === 'lost' && this.token !== null && this.tries < RETRY.length && this.returns < MOST_RETRIES) {
      this.returns++;
      const token = this.token;
      this.timer = setTimeout(() => {
        this.timer = null;
        this.connect({ kind: 'resume', token });
        this.onChange();
      }, RETRY[this.tries++]);
    } else {
      // A browser is not told why a connection was refused, so one that never got in says no more than this.
      this.problem = error === 'lost' && this.token === null ? 'unreachable' : error;
    }
    this.onChange();
  }
}
