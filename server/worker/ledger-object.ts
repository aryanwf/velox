/** The one object that keeps the daily budget (../budget.ts). A room granted and a report write one row each. */
import { DurableObject } from 'cloudflare:workers';
import { Book, LIMITS, type Ledger, type LedgerStore, type Tally } from '../budget';
import type { Env } from './env';

/** A variable that is missing or not a number leaves the standard. 0 closes the rooms. */
const number = (value: number | string, standard: number) => (Number.isFinite(Number(value ?? NaN)) ? Number(value) : standard);

export class LedgerObject extends DurableObject<Env> {
  private readonly book: Book;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.book = new Book(
      { get: () => this.storage.get(), put: (ledger) => this.storage.put(ledger) },
      {
        newRoomUnits: number(env.NEW_ROOM_UNITS, LIMITS.newRoomUnits),
        shutdownUnits: number(env.SHUTDOWN_UNITS, LIMITS.shutdownUnits),
        openRooms: number(env.OPEN_ROOMS, LIMITS.openRooms),
        roomsADay: number(env.ROOMS_A_DAY, LIMITS.roomsADay),
      },
    );
  }

  protected get storage(): LedgerStore {
    const { kv } = this.ctx.storage;
    return { get: () => kv.get<Ledger>('ledger'), put: (ledger) => kv.put('ledger', ledger) };
  }

  grant(code: string): boolean {
    return this.book.grant(code, Date.now());
  }

  report(code: string, tally: Tally, closed: boolean): boolean {
    return this.book.report(code, tally, closed, Date.now());
  }
}
