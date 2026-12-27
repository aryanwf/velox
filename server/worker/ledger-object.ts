/** The one object that keeps the daily budget (../budget.ts). Every call writes one row. */
import { DurableObject } from 'cloudflare:workers';
import { LIMITS, grant, newLedger, report, type Ledger, type Limits, type Tally } from '../budget';
import type { Env } from './env';

/** A variable that is missing or not a number leaves the standard. 0 closes the rooms. */
const number = (value: number | string, standard: number) => (Number.isFinite(Number(value ?? NaN)) ? Number(value) : standard);

export class LedgerObject extends DurableObject<Env> {
  grant(code: string): boolean {
    return this.book((ledger, limits) => grant(ledger, limits, code, Date.now()));
  }

  report(code: string, tally: Tally, closed: boolean): boolean {
    return this.book((ledger, limits) => report(ledger, limits, code, tally, closed, Date.now()));
  }

  private book(entry: (ledger: Ledger, limits: Limits) => boolean): boolean {
    const ledger = this.ctx.storage.kv.get<Ledger>('ledger') ?? newLedger();
    const answer = entry(ledger, {
      newRoomUnits: number(this.env.NEW_ROOM_UNITS, LIMITS.newRoomUnits),
      shutdownUnits: number(this.env.SHUTDOWN_UNITS, LIMITS.shutdownUnits),
      openRooms: number(this.env.OPEN_ROOMS, LIMITS.openRooms),
      roomsADay: number(this.env.ROOMS_A_DAY, LIMITS.roomsADay),
    });
    this.ctx.storage.kv.put('ledger', ledger);
    return answer;
  }
}
