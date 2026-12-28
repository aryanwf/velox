/**
 * The Durable Object of one room code: it hosts a `Room` (../room.ts, which says what a host has to do) with WebSocket
 * Hibernation. The record is in storage, what belongs to one connection is attached to its socket, and a car state
 * touches neither storage nor the ledger. Every row written is counted for the ledger.
 */
import { DurableObject } from 'cloudflare:workers';
import { MAX_MESSAGE, parseClientMessage, type ServerMessage } from '../../src/net/protocol';
import { unitsOf, type Tally } from '../budget';
import { Room, type Attachment, type Output, type RoomRecord, type Usage } from '../room';
import type { Env } from './env';

/** Units a room gathers before it tells the ledger: about 2,000 messages. */
const REPORT_UNITS = 100;
/** Rows a room may have written that the ledger could not be told of: past that it ends, as nothing else would stop it. */
const MOST_OWED_ROWS = 1000;

/** What is stored: the record, and what was used and is not yet reported, which sleep must not lose. */
interface Stored {
  record: RoomRecord;
  owed: Tally;
}

/** What a socket carries through hibernation. */
interface Saved {
  id: string;
  peer: Attachment;
}

export type RoomStorage = Pick<DurableObjectStorage, 'getAlarm' | 'setAlarm' | 'deleteAll'> & { kv: Pick<SyncKvStorage, 'get' | 'put'> };

const random = () => crypto.getRandomValues(new Uint32Array(1))[0]!;
const nothing = (): Tally => ({ messages: 0, connections: 0, alarms: 0, rows: 0 });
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
  /** Rows, alarms, and counts that a failed call did not deliver, for the next report. */
  private owed: Tally;
  /** Units at which the ledger is next told; further off after it could not be, or every message would try again. */
  private due = REPORT_UNITS;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const stored = this.storage.kv.get<Stored>('room');
    this.owed = stored?.owed ?? nothing();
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
    this.made = stored !== undefined;
    this.room = this.host(stored?.record ?? null, attached);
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
    const now = Date.now();
    // A `create` that the room would refuse, for example a late one, asks no ledger and takes none of the day's rooms.
    // Nothing else is let in while the ledger is asked.
    if (!this.made && typeof data === 'string' && isCreate(data) && this.room.admits(id, now)) {
      return this.ctx.blockConcurrencyWhile(() => this.create(id, data, now));
    }
    await this.apply(this.room.message(id, data, now), id);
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

  private async create(id: string, data: string, now: number): Promise<void> {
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
    // With the time at which it was admitted: the answer of the ledger must not make it late.
    await this.apply(this.room.message(id, data, now), id);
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
    this.owed.rows++;
    this.storage.kv.put('room', { record, owed: this.owed } satisfies Stored);
    this.made = true;
  }

  private async apply(out: Output, from?: string): Promise<void> {
    if (from) this.keep(from);
    for (const { to, data } of out.send) this.send(to, data);
    for (const id of out.close) this.hangUp(id);
    if (this.room.closed) return this.finish();
    await this.persist(out.changed, out.deadline);
  }

  /**
   * Stores the record when it changed, and moves the alarm only when it has to ring sooner than it is set to: one that
   * rings early is set again. So a lobby that keeps changing writes one row each time, not two.
   */
  private async persist(changed: boolean, deadline: number | null): Promise<void> {
    // A room that nobody has made stores nothing, and has no deadline.
    if (!changed && !this.made) return;
    let sooner = false;
    if (deadline !== null) {
      if (this.alarmAt === undefined) this.alarmAt = await this.storage.getAlarm();
      sooner = this.alarmAt === null || deadline < this.alarmAt;
    }
    // Counted before the record is stored, so that the count includes it.
    if (sooner) this.owed.rows++;
    if (changed || sooner) this.store();
    if (sooner) {
      this.alarmAt = deadline;
      await this.storage.setAlarm(deadline!);
    }
  }

  /** The room is over: nothing of it stays, and a new one can be made under the same code. */
  private async finish(): Promise<void> {
    const usage = this.room.takeUsage();
    const made = this.made;
    this.room = this.host(null);
    this.made = false;
    if (!made) return;
    this.alarmAt = null;
    const tally = this.take(usage);
    // The record and the alarm.
    tally.rows += 2;
    await this.storage.deleteAll();
    await this.report(tally, true);
  }

  /** Reports to the ledger now and then, and ends the room when the day's budget is used up or cannot be kept. */
  private async tally(): Promise<void> {
    if (!this.made) return;
    const { messages, connections } = this.room.unreported();
    const { owed, room } = this;
    if (unitsOf({ ...owed, messages: messages + owed.messages, connections: connections + owed.connections }) < this.due) return;
    this.due = REPORT_UNITS;
    const usage = this.take(room.takeUsage());
    for (const id of this.sockets.keys()) this.keep(id);
    this.store();
    const stop = (await this.report(usage, false)) || this.owed.rows >= MOST_OWED_ROWS;
    if (stop && this.room === room) await this.apply(room.shutdown('limit', Date.now()));
  }

  /** Joins the room's counts to the host's own, which start again. */
  private take({ messages, connections }: Usage): Tally {
    const { owed } = this;
    this.owed = nothing();
    return { ...owed, messages: messages + owed.messages, connections: connections + owed.connections };
  }

  private async report(tally: Tally, closed: boolean): Promise<boolean> {
    try {
      return await this.ledger.report(this.ctx.id.name!, tally, closed);
    } catch {
      this.owed.messages += tally.messages;
      this.owed.connections += tally.connections;
      this.owed.alarms += tally.alarms;
      this.owed.rows += tally.rows;
      this.due = unitsOf(this.owed) + REPORT_UNITS;
      if (!closed) this.store();
      return false;
    }
  }
}
