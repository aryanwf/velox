/** A room and its players in simulated time, joined by links that behave like TCP: late, uneven, but in order. */
import { Rng } from '../../src/core/rng';
import { defaultVehicleConfig } from '../../src/core/vehicleConfig';
import type { RaceSettings } from '../../src/net/protocol';
import { Session, type Greeting, type Transport } from '../../src/net/session';
import { Room, type Output, type RoomOptions } from '../../server/room';

export const SETTINGS: RaceSettings = { track: 'copperyard', laps: 1, weather: 'rain', time: 'night', max: 8 };
export const car = () => defaultVehicleConfig('h7');

export const random = (seed = 1) => {
  const rng = new Rng(seed);
  return () => Math.floor(rng.next() * 0x1_0000_0000) >>> 0;
};

export interface Line {
  /** One way between browser and room, ms: half the delay from player to player. */
  delay: number;
  /** Up to this much more for each message. */
  jitter?: number;
  /** Every `every` ms nothing gets through for `for` ms. */
  stall?: { every: number; for: number };
  /** Share of car states that are lost, which TCP never does but a sender short of bandwidth may. */
  loss?: number;
}

interface Packet {
  at: number;
  data: string | Uint8Array | null;
}

export interface Client {
  readonly id: string;
  readonly session: Session;
  /** Messages that reached the room. */
  sent: number;
  /** Cuts the connection; the browser notices at once, the room after the delay. */
  cut(): void;
}

/** A connection to the room, before anything has been said over it. */
export interface Plug {
  readonly id: string;
  readonly transport: Transport;
  /** Cuts it; the browser notices at once, the room after the delay. */
  cut(): void;
}

export class World {
  now = 1_000_000;
  room: Room;
  deadline: number | null = null;
  /** How often the room had something new to store. */
  writes = 0;
  private readonly links = new Map<string, { up: Packet[]; down: Packet[]; line: Line; transport: Transport; open: boolean; sent: number }>();
  private readonly rng = new Rng(7);
  private count = 0;

  constructor(options: Partial<RoomOptions> = {}) {
    this.room = new Room({ random: random(), ...options });
  }

  open(line: Line = { delay: 20 }): Plug {
    const id = `c${++this.count}`;
    const up: Packet[] = [];
    const down: Packet[] = [];
    const transport: Transport = {
      send: (data) => {
        if (typeof data !== 'string' && line.loss && this.rng.chance(line.loss)) return;
        this.carry(up, line, typeof data === 'string' ? data : data.slice());
      },
      close: () => this.carry(up, line, null),
      onMessage: null,
      onClose: null,
    };
    const link = { up, down, line, transport, open: true, sent: 0 };
    this.links.set(id, link);
    this.apply(this.room.connect(id, this.now), this.now);
    return {
      id,
      transport,
      cut: () => {
        this.carry(up, line, null);
        link.open = false;
        transport.onClose?.();
      },
    };
  }

  join(greeting: Greeting, line: Line = { delay: 20 }): Client {
    const offset = this.rng.range(-500_000, 500_000);
    const { id, transport, cut } = this.open(line);
    const link = this.links.get(id)!;
    return {
      id,
      session: new Session(transport, greeting, () => this.now + offset),
      get sent() {
        return link.sent;
      },
      cut,
    };
  }

  host(name = 'Ada', line?: Line, settings: Partial<RaceSettings> = {}): Client {
    return this.join({ kind: 'create', name, car: car(), settings: { ...SETTINGS, ...settings } }, line);
  }

  guest(name = 'Bo', line?: Line): Client {
    return this.join({ kind: 'join', name, car: car() }, line);
  }

  /** Lets `ms` pass in frames of a 60th of a second, or as long as `step` says, calling `frame` in each. */
  run(ms: number, frame?: (passed: number) => void, step: () => number = () => 1000 / 60): void {
    for (const end = this.now + ms; this.now < end; ) {
      const passed = step();
      this.now += passed;
      this.deliver();
      // Hosts may ring a little early.
      if (this.deadline !== null && this.now >= this.deadline - 1) this.apply(this.room.alarm(this.deadline - 1), this.now);
      frame?.(passed);
    }
  }

  private carry(queue: Packet[], line: Line, data: Packet['data']): void {
    let at = this.now + line.delay + this.rng.next() * (line.jitter ?? 0);
    if (line.stall && this.now % line.stall.every < line.stall.for) at += line.stall.for - (this.now % line.stall.every);
    queue.push({ at: Math.max(at, queue[queue.length - 1]?.at ?? 0), data });
  }

  private deliver(): void {
    for (;;) {
      let first: { id: string; queue: Packet[] } | null = null;
      for (const [id, link] of this.links) {
        for (const queue of [link.up, link.down]) {
          if (queue.length && queue[0]!.at <= this.now && (!first || queue[0]!.at < first.queue[0]!.at)) first = { id, queue };
        }
      }
      if (!first) return;
      const link = this.links.get(first.id)!;
      const { at, data } = first.queue.shift()!;
      if (first.queue === link.up) {
        if (data !== null) link.sent++;
        this.apply(data === null ? this.room.disconnect(first.id, at) : this.room.message(first.id, data, at), at);
      } else if (link.open) {
        if (data !== null) link.transport.onMessage?.(data);
        else {
          link.open = false;
          link.transport.onClose?.();
        }
      }
    }
  }

  private apply(output: Output, at: number): void {
    const send = (to: string, data: Packet['data']) => {
      const link = this.links.get(to);
      if (!link) return;
      const now = this.now;
      this.now = at;
      this.carry(link.down, link.line, data);
      this.now = now;
    };
    for (const { to, data } of output.send) send(to, data);
    for (const to of output.close) send(to, null);
    this.deadline = output.deadline;
    if (output.changed) this.writes++;
  }
}
