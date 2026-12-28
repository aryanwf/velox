import { describe, expect, it } from 'vitest';
import { Book, LIMITS, grant, newLedger, report, unitsOf, type Ledger, type Limits } from '../../server/budget';
import { ROOM } from '../../server/room';

const NOON = Date.UTC(2026, 11, 27, 12);
const limits = (more: Partial<Limits> = {}): Limits => ({ ...LIMITS, ...more });
const nothing = { messages: 0, connections: 0, alarms: 0, rows: 0 };

describe('The daily budget', () => {
  it('counts a connection twice, twenty messages once, every row, and every call with the row it writes', () => {
    expect(unitsOf({ connections: 3, messages: 400, alarms: 2, rows: 50 })).toBe(78);
    const ledger = newLedger();
    expect(grant(ledger, limits(), 'AAAAAA', NOON)).toBe(true);
    report(ledger, limits(), 'AAAAAA', { connections: 2, messages: 2000, alarms: 1, rows: 30 }, false, NOON);
    expect(ledger.units).toBe(2 + 2 + 135);
  });

  it('opens no new room past its units, and counts the one that asked, which writes no row', () => {
    const ledger = newLedger();
    report(ledger, limits(), 'AAAAAA', { ...nothing, messages: 2000 }, false, NOON);
    expect(grant(ledger, limits({ newRoomUnits: 105 }), 'BBBBBB', NOON)).toBe(true);
    expect(grant(ledger, limits({ newRoomUnits: 105 }), 'CCCCCC', NOON)).toBe(false);
    expect(ledger.units).toBe(102 + 2 + 1 + 2);
  });

  it('says when running rooms have to stop', () => {
    const ledger = newLedger();
    const tight = limits({ shutdownUnits: 260 });
    const messages = { ...nothing, messages: 2000 };
    expect(report(ledger, tight, 'AAAAAA', messages, false, NOON)).toBe(false);
    expect(report(ledger, tight, 'AAAAAA', messages, false, NOON)).toBe(false);
    expect(report(ledger, tight, 'AAAAAA', messages, false, NOON)).toBe(true);
  });

  it('starts again at 00:00 UTC, with rooms that are still open still counted', () => {
    const ledger = newLedger();
    const midnight = Date.UTC(2026, 11, 28);
    const tight = limits({ newRoomUnits: 100, openRooms: 2 });
    expect(grant(ledger, tight, 'AAAAAA', midnight - 60_000)).toBe(true);
    report(ledger, tight, 'AAAAAA', { ...nothing, messages: 2000 }, false, midnight - 1000);
    expect(grant(ledger, tight, 'BBBBBB', midnight - 1)).toBe(false);
    expect(grant(ledger, tight, 'BBBBBB', midnight)).toBe(true);
    expect([ledger.units, ledger.rooms]).toEqual([2, 1]);
    expect(grant(ledger, tight, 'CCCCCC', midnight)).toBe(false);
  });

  it('keeps only so many rooms open, and frees a place when one closes or its time is over', () => {
    const ledger = newLedger();
    const two = limits({ openRooms: 2 });
    expect(grant(ledger, two, 'AAAAAA', NOON)).toBe(true);
    expect(grant(ledger, two, 'BBBBBB', NOON + 1000)).toBe(true);
    expect(grant(ledger, two, 'CCCCCC', NOON + 2000)).toBe(false);
    report(ledger, two, 'AAAAAA', nothing, true, NOON + 3000);
    expect(grant(ledger, two, 'CCCCCC', NOON + 4000)).toBe(true);
    // A room that never says it has closed cannot outlive its lifetime.
    const later = NOON + ROOM.lifetime + 120_000;
    expect(grant(ledger, two, 'DDDDDD', later)).toBe(true);
    expect(grant(ledger, two, 'EEEEEE', later)).toBe(true);
    expect(Object.keys(ledger.open)).toEqual(['DDDDDD', 'EEEEEE']);
  });

  it('opens only so many rooms a day', () => {
    const ledger = newLedger();
    const few = limits({ roomsADay: 2 });
    for (const code of ['AAAAAA', 'BBBBBB']) {
      expect(grant(ledger, few, code, NOON)).toBe(true);
      report(ledger, few, code, nothing, true, NOON);
    }
    expect(grant(ledger, few, 'CCCCCC', NOON)).toBe(false);
  });

  it('holds a code that is still listed to the limits and the day’s count, though it has its place', () => {
    const ledger = newLedger();
    expect(grant(ledger, limits({ openRooms: 1 }), 'AAAAAA', NOON)).toBe(true);
    expect(grant(ledger, limits({ openRooms: 1 }), 'AAAAAA', NOON)).toBe(true);
    expect(ledger.rooms).toBe(2);
    expect(grant(ledger, limits({ roomsADay: 2 }), 'AAAAAA', NOON)).toBe(false);
    expect(grant(ledger, limits({ newRoomUnits: ledger.units }), 'AAAAAA', NOON)).toBe(false);
  });

  it('writes nothing for a refusal, and stores what refusals used with the next entry', () => {
    let stored: Ledger | undefined;
    let puts = 0;
    const store = { get: () => stored && structuredClone(stored), put: (ledger: Ledger) => void (puts++, (stored = structuredClone(ledger))) };
    const book = new Book(store, limits({ roomsADay: 1 }));
    expect(book.grant('AAAAAA', NOON)).toBe(true);
    const units = stored!.units;
    for (let i = 0; i < 300; i++) expect(book.grant(`B${i}`, NOON)).toBe(false);
    expect([puts, stored!.units]).toEqual([1, units]);
    book.report('AAAAAA', nothing, true, NOON);
    expect([puts, stored!.units]).toEqual([2, units + 300 * 3 + 2]);
    // Refusals of an earlier day are not carried into a new one.
    const tomorrow = NOON + 86_400_000;
    for (let i = 0; i < 10; i++) book.grant('CCCCCC', NOON);
    expect(book.grant('CCCCCC', tomorrow)).toBe(true);
    expect([puts, stored!.units]).toEqual([3, 2]);
  });

  it('writes nothing from the first refusal on', () => {
    let puts = 0;
    const book = new Book({ get: () => undefined, put: () => void puts++ }, limits({ newRoomUnits: 0 }));
    for (let i = 0; i < 300; i++) expect(book.grant(`A${i}`, NOON)).toBe(false);
    expect(puts).toBe(0);
  });
});
