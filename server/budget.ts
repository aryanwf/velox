/**
 * What the rooms may use of the free allowance in one day (UTC). Counted in request units, to the safe side: two for a
 * WebSocket connection (the request in front and the one to the room), one for 20 incoming messages, one for an alarm,
 * one for a call of this ledger, and one for every row written, by a room or by this ledger. Rows count because a day
 * allows as few of them as requests, and no Durable Object of the account starts once they are used up.
 *
 * Anybody can ask for a room as often as they like, so a refusal writes nothing: its requests are added in memory and
 * stored with the next entry, or forgotten if this object sleeps first.
 */
import { ROOM, type Usage } from './room';

export interface Limits {
  /** Units after which no new room opens, and after which running rooms are shut down. */
  newRoomUnits: number;
  shutdownUnits: number;
  openRooms: number;
  roomsADay: number;
}

/** The account allows 100,000 requests a day, and others use it too. */
export const LIMITS: Readonly<Limits> = { newRoomUnits: 40_000, shutdownUnits: 60_000, openRooms: 10, roomsADay: 300 };

export interface Tally extends Usage {
  alarms: number;
  rows: number;
}

export interface Ledger {
  /** Days since 1970. */
  day: number;
  units: number;
  rooms: number;
  /** Open rooms by code, with the time at which an entry lapses, should its room never say that it has closed. */
  open: Record<string, number>;
}

const DAY = 86_400_000;
/** A room never lasts longer than its lifetime. */
const LAPSE = ROOM.lifetime + 60_000;

export const unitsOf = ({ connections, messages, alarms, rows }: Tally): number => connections * 2 + messages / 20 + alarms + rows;

export const newLedger = (): Ledger => ({ day: 0, units: 0, rooms: 0, open: {} });

/** Every call starts here: a new day, lapsed rooms, and the request that the call is. */
function call(ledger: Ledger, now: number): void {
  const day = Math.floor(now / DAY);
  if (day !== ledger.day) {
    ledger.day = day;
    ledger.units = 0;
    ledger.rooms = 0;
  }
  for (const [code, lapses] of Object.entries(ledger.open)) if (now >= lapses) delete ledger.open[code];
  ledger.units++;
}

/** Whether the room `code` may be made. */
export function grant(ledger: Ledger, limits: Limits, code: string, now: number): boolean {
  call(ledger, now);
  // A code that is still listed (its room never said it closed) holds a place already, but is held to the rest.
  const others = Object.keys(ledger.open).filter((open) => open !== code).length;
  if (ledger.units >= limits.newRoomUnits || ledger.rooms >= limits.roomsADay || others >= limits.openRooms) {
    // A room that was refused never reports its connection.
    ledger.units += 2;
    return false;
  }
  // The row that keeps this entry.
  ledger.units++;
  ledger.open[code] = now + LAPSE;
  ledger.rooms++;
  return true;
}

/** Takes in what a room has used. True when running rooms have to stop. */
export function report(ledger: Ledger, limits: Limits, code: string, tally: Tally, closed: boolean, now: number): boolean {
  call(ledger, now);
  // And the row that keeps this entry.
  ledger.units += 1 + unitsOf(tally);
  if (closed) delete ledger.open[code];
  return ledger.units >= limits.shutdownUnits;
}

export interface LedgerStore {
  get(): Ledger | undefined;
  put(ledger: Ledger): void;
}

/** The ledger as its host keeps it: in memory, and stored for a room that is granted and for a report only. */
export class Book {
  private readonly store: LedgerStore;
  private readonly limits: Limits;
  private ledger: Ledger | undefined;

  constructor(store: LedgerStore, limits: Limits) {
    this.store = store;
    this.limits = limits;
  }

  grant(code: string, now: number): boolean {
    const ledger = this.read();
    const granted = grant(ledger, this.limits, code, now);
    if (granted) this.store.put(ledger);
    return granted;
  }

  report(code: string, tally: Tally, closed: boolean, now: number): boolean {
    const ledger = this.read();
    const stop = report(ledger, this.limits, code, tally, closed, now);
    this.store.put(ledger);
    return stop;
  }

  private read(): Ledger {
    return (this.ledger ??= this.store.get() ?? newLedger());
  }
}
