/**
 * The Durable Object of one room code: it hosts a `Room` (../room.ts, which says what a host has to do) with WebSocket
 * Hibernation. The record is in storage, what belongs to one connection is attached to its socket, and a car state
 * touches neither storage nor the ledger.
 */
import { DurableObject } from 'cloudflare:workers';
import { MAX_MESSAGE, parseClientMessage, type ServerMessage } from '../../src/net/protocol';
import { unitsOf, type Tally } from '../budget';
import { ROOM, Room, type Attachment, type Output, type RoomRecord, type Usage } from '../room';
import type { Env } from './env';

/** Units a room gathers before it tells the ledger: about 2,000 messages. */
const REPORT_UNITS = 100;

/** What a socket carries through hibernation. */
interface Saved {
  id: string;
  peer: Attachment;
}

export type RoomStorage = Pick<DurableObjectStorage, 'getAlarm' | 'setAlarm' | 'deleteAll'> & { kv: Pick<SyncKvStorage, 'get' | 'put'> };

const random = () => crypto.getRandomValues(new Uint32Array(1))[0]!;
const idOf = (socket: WebSocket) => (socket.deserializeAttachment() as Saved | null)?.id;
const isCreate = (data: string) => {
  const message = data.length <= MAX_MESSAGE ? parseClientMessage(data) : null;
  return typeof message === 'object' && message?.t === 'create';
};

export class RoomObject extends DurableObject<Env> {
  private room: Room;
  private readonly sockets = new Map<string, WebSocket>();
  /** A record is stored: the room has been made. */
  private made: boolean;
  /** What getAlarm() would say; undefined until asked. */
  private alarmAt: number | null | undefined;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Alarms, and counts that a failed call did not deliver, for the next report. */
  private owed: Tally = { messages: 0, connections: 0, alarms: 0 };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const record = this.storage.kv.get<RoomRecord>('room') ?? null;
    const attached: [string, Attachment][] = [];
    for (const socket of ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.READY_STATE_OPEN) continue;
      const saved = socket.deserializeAttachment() as Saved | null;
      if (!saved) {
        socket.close(1011);
        continue;
      }
      this.sockets.set(saved.id, socket);
      attached.push([saved.id, saved.peer]);
    }
    this.made = record !== null;
    this.room = this.host(record, attached);
  }

  protected get storage(): RoomStorage {
    return this.ctx.storage;
  }

  override async fetch(_request: Request): Promise<Response> {
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    const id = crypto.randomUUID();
    this.ctx.acceptWebSocket(server);
    this.sockets.set(id, server);
    await this.apply(this.room.connect(id, Date.now()), id);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const id = idOf(socket);
    if (!id || !this.sockets.has(id)) return;
    // Nothing else is let in while the ledger is asked.
    if (!this.made && typeof data === 'string' && isCreate(data)) return this.ctx.blockConcurrencyWhile(() => this.create(id, data));
    await this.apply(this.room.message(id, data, Date.now()), id);
    await this.tally();
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    await this.gone(socket);
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.gone(socket);
  }

  override async alarm(): Promise<void> {
    this.owed.alarms++;
    // It has rung: what was set is no longer known.
    this.alarmAt = undefined;
    await this.apply(this.room.alarm(Date.now()));
    await this.tally();
  }

  private host(record: RoomRecord | null, attached: [string, Attachment][] = []): Room {
    return new Room({ random, stateRate: Number(this.env.STATE_RATE), record, attached });
  }

  private get ledger() {
    return this.env.LEDGER.get(this.env.LEDGER.idFromName('ledger'));
  }

  private async create(id: string, data: string): Promise<void> {
    let granted = false;
    try {
      granted = await this.ledger.grant(this.ctx.id.name!);
    } catch {
      // Without the ledger there is no new room.
    }
    if (!granted) {
      this.send(id, JSON.stringify({ t: 'error', code: 'limit' } satisfies ServerMessage));
      this.hangUp(id);
      return this.apply(this.room.disconnect(id, Date.now()));
    }
    await this.apply(this.room.message(id, data, Date.now()), id);
    if (!this.made) await this.report({ messages: 0, connections: 0 }, true);
  }

  private async gone(socket: WebSocket): Promise<void> {
    const id = idOf(socket);
    if (!id) return;
    this.hangUp(id, socket);
    // Also for a socket that was not open any more on waking: the room then finds its player missing.
    await this.apply(this.room.disconnect(id, Date.now()));
  }

  private send(id: string, data: string | Uint8Array): void {
    try {
      this.sockets.get(id)?.send(data);
    } catch {
      // The other side has gone; its close event follows.
    }
  }

  private hangUp(id: string, socket = this.sockets.get(id)): void {
    this.sockets.delete(id);
    try {
      socket?.close(1000);
    } catch {
      // Already closed.
    }
  }

  private keep(id: string): void {
    const peer = this.room.attachment(id);
    if (peer) this.sockets.get(id)?.serializeAttachment({ id, peer } satisfies Saved);
  }

  private store(): void {
    const record = this.room.save();
    if (!record) return;
    this.storage.kv.put('room', record);
    this.made = true;
  }

  private async apply(out: Output, from?: string): Promise<void> {
    if (from) this.keep(from);
    for (const { to, data } of out.send) this.send(to, data);
    for (const id of out.close) this.hangUp(id);
    if (this.room.closed) return this.finish();
    if (out.changed) this.store();
    await this.arm(out.deadline);
  }

  private async arm(deadline: number | null): Promise<void> {
    if (!this.made) return this.stayAwake(deadline !== null);
    this.stayAwake(false);
    if (deadline === null) return;
    if (this.alarmAt === undefined) this.alarmAt = await this.storage.getAlarm();
    if (deadline === this.alarmAt) return;
    this.alarmAt = deadline;
    await this.storage.setAlarm(deadline);
  }

  /**
   * A room that nobody has made must leave nothing in storage, an alarm included. A timer stands in: it keeps the
   * object, and so its sockets' place in the room, in memory until they have joined or been closed.
   */
  private stayAwake(waiting: boolean): void {
    if (!waiting) {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
    } else {
      this.timer ??= setTimeout(() => {
        this.timer = null;
        void this.apply(this.room.alarm(Date.now()));
      }, ROOM.join);
    }
  }

  /** The room is over: nothing of it stays, and a new one can be made under the same code. */
  private async finish(): Promise<void> {
    const usage = this.room.takeUsage();
    const made = this.made;
    this.room = this.host(null);
    this.made = false;
    this.stayAwake(false);
    if (!made) return;
    this.alarmAt = null;
    // Takes the alarm with it.
    await this.storage.deleteAll();
    await this.report(usage, true);
  }

  /** Reports to the ledger now and then, and ends the room when the day's budget is used up. */
  private async tally(): Promise<void> {
    if (!this.made) return;
    const { messages, connections } = this.room.unreported();
    const { owed, room } = this;
    if (unitsOf({ messages: messages + owed.messages, connections: connections + owed.connections, alarms: owed.alarms }) < REPORT_UNITS) return;
    const usage = room.takeUsage();
    for (const id of this.sockets.keys()) this.keep(id);
    this.store();
    if ((await this.report(usage, false)) && this.room === room) await this.apply(room.shutdown('limit', Date.now()));
  }

  private async report({ messages, connections }: Usage, closed: boolean): Promise<boolean> {
    const { owed } = this;
    this.owed = { messages: 0, connections: 0, alarms: 0 };
    const tally: Tally = { messages: messages + owed.messages, connections: connections + owed.connections, alarms: owed.alarms };
    try {
      return await this.ledger.report(this.ctx.id.name!, tally, closed);
    } catch {
      this.owed.messages += tally.messages;
      this.owed.connections += tally.connections;
      this.owed.alarms += tally.alarms;
      return false;
    }
  }
}
