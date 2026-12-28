/** Simulated players over real sockets: the real link, session and transport, the cars moved along at a set speed. */
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { loadTrack } from '../../src/core/tracks';
import { defaultVehicleConfig } from '../../src/core/vehicleConfig';
import { RoomLink, type LinkOptions } from '../../src/net/link';
import type { RaceSettings } from '../../src/net/protocol';
import { socketTransport } from '../../src/net/socket';
import { carState } from '../../src/net/state';

export const SETTINGS: RaceSettings = { track: 'copperyard', laps: 1, weather: 'rain', time: 'night', max: 8 };
export const LENGTH = loadTrack(SETTINGS.track).length;
export const SITE = 'https://veloxrace.pages.dev';
export const car = () => defaultVehicleConfig('h7');

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export async function until(what: string, condition: () => boolean, ms = 30_000): Promise<void> {
  for (const end = Date.now() + ms; !condition(); await sleep(20)) {
    if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`);
  }
}

/** Node's WebSocket sends no Origin by itself, as a browser does, but takes headers. */
export const withOrigin = (url: string, origin: string) => new WebSocket(url, { headers: { Origin: origin } } as unknown as string[]);

export interface Traffic {
  statesSent: number;
  statesReceived: number;
}

export class Player {
  readonly link: RoomLink;
  readonly traffic: Traffic = { statesSent: 0, statesReceived: 0 };
  /** Others that were drawn, and the largest distance from where their speed puts them. */
  readonly seen = new Set<number>();
  private readonly own = carState();
  private readonly drawn = carState();

  constructor(
    port: number,
    open: (name: string, options: LinkOptions) => RoomLink,
    readonly name: string,
    /** m/s */
    readonly speed: number,
    origin = SITE,
  ) {
    const Browser = class extends WebSocket {
      constructor(url: string) {
        super(url, { headers: { Origin: origin } } as unknown as string[]);
      }
    };
    const { traffic } = this;
    this.link = open(name, {
      server: `ws://127.0.0.1:${port}/room/`,
      open: (url) => {
        const transport = socketTransport(url, Browser);
        const send = transport.send.bind(transport);
        transport.send = (data) => {
          if (typeof data !== 'string') traffic.statesSent++;
          send(data);
        };
        // The session sets onMessage after this; count on the way through.
        let receive: typeof transport.onMessage = null;
        Object.defineProperty(transport, 'onMessage', {
          get: () => (data: string | ArrayBuffer | Uint8Array) => {
            if (typeof data !== 'string') traffic.statesReceived++;
            receive?.(data);
          },
          set: (handler) => (receive = handler),
        });
        return transport;
      },
    });
  }

  get session() {
    return this.link.session;
  }

  frame(): void {
    const { session } = this;
    const startsIn = session.startsIn;
    const me = session.me;
    if (startsIn === null || !me) return session.frame(null);
    const track = loadTrack(session.room!.settings.track);
    const grid = track.gridSlot(me.grid);
    const seconds = Math.max(0, -startsIn / 1000);
    const end = session.room!.settings.laps * track.length + 20;
    this.own.s = Math.min(grid.s + this.speed * seconds, end);
    this.own.x = grid.x;
    this.own.speed = seconds > 0 && this.own.s < end ? this.speed : 0;
    session.frame(this.own);
    for (const other of session.room!.players) if (session.remote(other.slot, this.drawn)) this.seen.add(other.slot);
  }
}

/** Players who live on a 60 Hz clock, as a browser's frames do. */
export class Table {
  readonly players: Player[] = [];
  private readonly timer = setInterval(() => this.players.forEach((p) => p.frame()), 16);

  constructor(private readonly port: number) {}

  create(name = 'p0', speed = 110, settings: Partial<RaceSettings> = {}, port = this.port): Player {
    const player = new Player(port, (n, options) => RoomLink.create(n, car(), { ...SETTINGS, ...settings }, options), name, speed);
    this.players.push(player);
    return player;
  }

  join(code: string, name: string, speed = 100, port = this.port, origin = SITE): Player {
    const player = new Player(port, (n, options) => RoomLink.join(code, n, car(), options), name, speed, origin);
    this.players.push(player);
    return player;
  }

  /** A room of `count`, all in the lobby; the first is the host, and each is a little slower than the one before. */
  async room(count: number): Promise<Player[]> {
    const host = this.create();
    await until('the room is made', () => host.session.room !== null || host.link.problem !== null);
    // 4 m/s apart: more than a busy machine can shift two finishing times against each other.
    for (let i = 1; i < count; i++) this.join(host.link.code, `p${i}`, 110 - i * 4);
    await until('all are in', () => this.players.every((p) => p.session.room?.players.length === count));
    return [...this.players];
  }

  async all(phase: string, ms?: number): Promise<void> {
    await until(`all see ${phase}`, () => this.players.every((p) => p.session.phase === phase), ms).catch((error) => {
      throw new Error(`${error.message}: ${this.players.map((p) => `${p.name} ${p.session.phase} ${p.link.problem}`).join(', ')}`);
    });
  }

  ready(): void {
    for (const { session } of this.players) session.setReady(true);
  }

  end(): void {
    clearInterval(this.timer);
    for (const player of this.players) player.link.leave();
    this.players.length = 0;
  }
}

/** A line between one player and the server that can be cut, or go silent without closing. */
export async function line(target: number) {
  const open = new Set<[Socket, Socket]>();
  const server = createServer((near) => {
    const far = connect(target, '127.0.0.1');
    const pair: [Socket, Socket] = [near, far];
    open.add(pair);
    near.pipe(far);
    far.pipe(near);
    for (const end of pair) {
      end.on('error', () => {});
      end.on('close', () => {
        near.destroy();
        far.destroy();
        open.delete(pair);
      });
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    port: (server.address() as AddressInfo).port,
    cut: () => open.forEach((pair) => pair.forEach((end) => end.destroy())),
    /** What is open now says nothing more; a new connection works. */
    silence: () =>
      open.forEach(([near, far]) => {
        near.unpipe(far);
        far.unpipe(near);
        near.pause();
        far.pause();
      }),
    close: () => {
      open.forEach((pair) => pair.forEach((end) => end.destroy()));
      server.close();
    },
  };
}
