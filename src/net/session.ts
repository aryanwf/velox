/**
 * The browser's side of a room, whatever carries the messages. The game calls frame() once per frame with its own car,
 * reads `room` and asks for the other cars with remote().
 */
import { loadTrack } from '../core/tracks';
import type { Track } from '../core/track';
import type { VehicleConfig } from '../core/vehicleConfig';
import { ClockSync } from './clock';
import {
  MAX_PLAYERS, PROTOCOL_VERSION, STATE_RATE, parseServerMessage,
  type ClientMessage, type Phase, type PlayerView, type RaceSettings, type Reason, type RoomView, type ServerMessage,
} from './protocol';
import { RemoteCar } from './remote';
import { RELAY_BYTES, STATE_BYTES, carState, decodeState, encodeState, type CarState } from './state';

/** An open connection to one room. */
export interface Transport {
  /** Must have copied `data` by the time it returns: the buffer is used again. */
  send(data: string | Uint8Array): void;
  close(): void;
  onMessage: ((data: string | ArrayBuffer | Uint8Array) => void) | null;
  onClose: (() => void) | null;
}

export type Greeting =
  | { kind: 'create'; name: string; car: VehicleConfig; settings: RaceSettings }
  | { kind: 'join'; name: string; car: VehicleConfig }
  | { kind: 'resume'; token: string };

/** Pings right after joining, so that the clock is good before a race, then now and again. ms. */
const FIRST_PINGS = 5;
const PING = { first: 200, racing: 5000, waiting: 20_000 } as const;
/** Between two states of a car that stands or has finished, ms. */
export const IDLE_SEND = 700;

export class Session {
  room: RoomView | null = null;
  slot: number | null = null;
  /** Keep it to come back after a reload or a lost connection. */
  token: string | null = null;
  /** Why the session is over, or null while it is not. */
  error: Reason | null = null;
  /** Where the room last saw this car, after coming back to a race. */
  you: { s: number; x: number; time: number } | null = null;
  stateRate: number = STATE_RATE.standard;
  onChange: () => void = () => {};
  private readonly clock = new ClockSync();
  private readonly cars: RemoteCar[];
  private track: Track | null = null;
  private pings = 0;
  private nextPing = 0;
  private nextState = 0;
  private stamp = 0;
  private seq = 0;
  private racedFrom: number | null = null;
  private mine: PlayerView | null = null;
  private readonly packet = new Uint8Array(STATE_BYTES);
  private readonly incoming = carState();

  /** `now` is a steady clock of the browser in ms. */
  constructor(
    private readonly transport: Transport,
    greeting: Greeting,
    private readonly now: () => number,
  ) {
    const progress = (s: number, x: number) => this.track?.progress(s, x) ?? 1;
    this.cars = Array.from({ length: MAX_PLAYERS }, () => new RemoteCar(progress));
    transport.onMessage = (data) => this.receive(data);
    transport.onClose = () => this.end('lost');
    const v = PROTOCOL_VERSION;
    const { kind, ...rest } = greeting;
    this.send({ t: kind, v, ...rest } as ClientMessage);
  }

  get phase(): Phase | 'joining' | 'closed' {
    if (this.error) return 'closed';
    if (!this.room) return 'joining';
    const { phase, start } = this.room;
    return phase === 'countdown' && this.roomTime >= start! ? 'racing' : phase;
  }

  /** ms, as this browser estimates it. */
  get roomTime(): number {
    return this.clock.now(this.now());
  }

  /** ms until the start signal, 0 or less once it has been given; null outside a race. */
  get startsIn(): number | null {
    const phase = this.phase;
    return phase === 'countdown' || phase === 'racing' ? this.room!.start! - this.roomTime : null;
  }

  /** Round trip to the room in ms, for the display. */
  get roundTrip(): number | null {
    return this.clock.roundTrip;
  }

  get me(): PlayerView | null {
    return this.mine;
  }

  setReady(ready: boolean): void {
    this.send({ t: 'ready', ready });
  }

  setCar(name: string, car: VehicleConfig): void {
    this.send({ t: 'car', name, car });
  }

  /** Host only. */
  setSettings(settings: RaceSettings): void {
    this.send({ t: 'settings', settings });
  }

  rematch(): void {
    this.send({ t: 'rematch' });
  }

  leave(): void {
    this.send({ t: 'leave' });
    this.end('closed');
  }

  /**
   * Once per frame. `own` is this car as read by readCar(), or null while it is not on the road of this race; it is
   * stamped and sent as often as the room asks. `at` is the time on the browser's clock at which the car was there.
   */
  frame(own: CarState | null, at = this.now()): void {
    if (this.error || !this.room) return;
    const local = this.now();
    const phase = this.phase;
    const racing = phase === 'countdown' || phase === 'racing';
    this.clock.locked = racing;
    if (local >= this.nextPing) {
      this.send({ t: 'ping', at: local });
      this.nextPing = local + (++this.pings < FIRST_PINGS ? PING.first : racing ? PING.racing : PING.waiting);
    }
    if (!own || !racing || !this.clock.synced) return;
    const still = Math.abs(own.speed) < 0.5 && Math.abs(own.lateral) < 0.5;
    const interval = still || this.me?.finish != null ? IDLE_SEND : 1000 / this.stateRate;
    // Setting off does not wait for the slow rhythm of standing.
    this.nextState = Math.min(this.nextState, local + interval);
    // Half a frame early is closer to the rate than half a frame late.
    if (local < this.nextState - 4) return;
    this.nextState = Math.max(this.nextState + interval, local + interval / 2);
    this.stamp = Math.max(this.stamp + 1, Math.round(this.clock.now(local) - (local - at)));
    own.time = this.stamp;
    own.seq = this.seq = (this.seq + 1) & 0xffff;
    encodeState(own, this.packet);
    this.transport.send(this.packet);
  }

  /**
   * Writes the car of another player as it should be drawn at `at` on the browser's clock, or now. False if there is
   * nothing to draw. A frame's own timestamp keeps the motion even, however late in the frame this is asked.
   */
  remote(slot: number, out: CarState, at?: number): boolean {
    if (slot === this.slot || this.error) return false;
    return this.cars[slot]!.sample(at === undefined ? this.roomTime : this.roomTime - (this.now() - at), out);
  }

  /** ms since the newest state of another player's car, or Infinity before the first. */
  silent(slot: number): number {
    return this.roomTime - this.cars[slot]!.newest;
  }

  /** Room time that remote() showed last, and the delay behind the arrivals it aims at. */
  shown(slot: number): { at: number; delay: number } {
    return this.cars[slot]!;
  }

  private send(message: ClientMessage): void {
    if (!this.error) this.transport.send(JSON.stringify(message));
  }

  private end(reason: Reason): void {
    if (this.error) return;
    this.error = reason;
    this.transport.close();
    this.onChange();
  }

  private receive(data: string | ArrayBuffer | Uint8Array): void {
    if (this.error) return;
    if (typeof data !== 'string') {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const slot = bytes[STATE_BYTES]!;
      if (bytes.length === RELAY_BYTES && slot < MAX_PLAYERS && slot !== this.slot && decodeState(bytes, this.incoming)) {
        this.cars[slot]!.push(this.incoming, this.roomTime);
      }
      return;
    }
    const message = parseServerMessage(data);
    if (message === 'version') this.end('version');
    else if (message) this.told(message);
  }

  private told(message: ServerMessage): void {
    switch (message.t) {
      case 'error':
        return this.end(message.code);
      case 'pong':
        return this.clock.sample(message.at, this.now(), message.now);
      case 'welcome':
        this.slot = message.slot;
        this.token = message.token;
        this.you = message.you;
        this.setRate(message.stateRate);
        this.clock.guess(message.now, this.now());
        this.nextPing = 0;
        break;
      case 'room': {
        const { room } = message;
        this.room = room;
        // Looked up once: frame() asks for it.
        this.mine = room.players.find((p) => p.slot === this.slot) ?? null;
        this.track = loadTrack(room.settings.track);
        this.setRate(room.stateRate);
        if (room.start !== null && room.start !== this.racedFrom) {
          // A new race: everybody is back on the grid.
          this.racedFrom = room.start;
          this.cars.forEach((car) => car.reset());
        }
      }
    }
    this.onChange();
  }

  private setRate(rate: number): void {
    this.stateRate = rate;
    for (const car of this.cars) car.rate = rate;
  }
}
