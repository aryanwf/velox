/**
 * The Worker as the live tests run it, never deployed: the real one, with its storage and ledger calls counted, shorter
 * timeouts if TEST_ROOM gives some, and a ledger that can be made to fail.
 */
import { env } from 'cloudflare:workers';
import type { LedgerStore, Tally } from '../budget';
import { ROOM } from '../room';
import type { Env } from '../worker/env';
import worker from '../worker/index';
import { LedgerObject as Ledger } from '../worker/ledger-object';
import { RoomObject as Rooms, type RoomStorage } from '../worker/room-object';

Object.assign(ROOM, JSON.parse((env as { TEST_ROOM?: string }).TEST_ROOM ?? '{}'));

/** One isolate runs every object here, so these are totals. */
const counts = { objects: 0, puts: 0, alarmsSet: 0, deletes: 0, alarmReads: 0, ledgerPuts: 0, grants: 0, reports: 0, units: 0, reported: { messages: 0, connections: 0, alarms: 0, rows: 0 } };
let ledgerBroken = false;

export class RoomObject extends Rooms {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    counts.objects++;
  }

  protected override get storage(): RoomStorage {
    const real = this.ctx.storage;
    return {
      kv: {
        get: <T>(key: string) => real.kv.get<T>(key),
        put: <T>(key: string, value: T) => (counts.puts++, real.kv.put(key, value)),
      },
      getAlarm: () => (counts.alarmReads++, real.getAlarm()),
      setAlarm: (time) => (counts.alarmsSet++, real.setAlarm(time)),
      deleteAll: () => (counts.deletes++, real.deleteAll()),
    };
  }
}

export class LedgerObject extends Ledger {
  protected override get storage(): LedgerStore {
    const real = super.storage;
    return { get: () => real.get(), put: (ledger) => (counts.ledgerPuts++, real.put(ledger)) };
  }

  override grant(code: string): boolean {
    counts.grants++;
    if (ledgerBroken) throw new Error('broken for a test');
    return this.total(super.grant(code));
  }

  override report(code: string, tally: Tally, closed: boolean): boolean {
    counts.reports++;
    if (ledgerBroken) throw new Error('broken for a test');
    counts.reported.messages += tally.messages;
    counts.reported.connections += tally.connections;
    counts.reported.alarms += tally.alarms;
    counts.reported.rows += tally.rows;
    return this.total(super.report(code, tally, closed));
  }

  /** Notes what the ledger has stored as counted for the day. */
  private total(answer: boolean): boolean {
    counts.units = this.ctx.storage.kv.get<{ units: number }>('ledger')?.units ?? 0;
    return answer;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === '/test/counts') return Response.json(counts);
    if (pathname === '/test/ledger') {
      ledgerBroken = searchParams.has('broken');
      return new Response('ok');
    }
    return worker.fetch(request, env);
  },
};
