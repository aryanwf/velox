import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepIntent, readIntent, takeInvite } from '../../src/core/invite';
import { CIRCUITS, REASONS, type OnlineView, type PlayerView, type Result, type RoomView } from '../../src/core/online';
import { defaultPreferences, parsePreferences } from '../../src/core/preferences';
import { defaultVehicleConfig } from '../../src/core/vehicleConfig';
import { parseSettings } from '../../src/net/protocol';
import {
  baseScreen, codeFrom, defaultName, defaultSettings, headline, inviteLink, lobbyStatus, noticeOf, raceFacts, roomPlace, standings, toApply,
} from '../../src/ui/roomState';

const view = (part: Partial<OnlineView> = {}): OnlineView => ({
  code: null, phase: 'off', room: null, slot: null, reconnecting: false, roundTrip: null, problem: null, ...part,
});

const player = (slot: number, part: Partial<PlayerView> = {}): PlayerView => ({
  slot, name: `P${slot}`, car: defaultVehicleConfig('h7'), ready: false, online: true, grid: slot, finish: null, out: null, ...part,
});

const room = (players: readonly PlayerView[]): RoomView => ({
  phase: 'lobby', settings: defaultSettings(), seed: 1, stateRate: 20, host: 0, start: null, players, results: null,
});

describe('Which menu a room asks for', () => {
  it('leaves single player alone outside a room', () => {
    expect(roomPlace(view())).toBeNull();
    expect(baseScreen(view(), 'title')).toBe('title');
    expect(baseScreen(view(), null)).toBeNull();
    expect(baseScreen(null, 'pause')).toBe('pause');
  });

  it('puts the room’s screen over every single player menu', () => {
    const at = (phase: OnlineView['phase']) => baseScreen(view({ phase }), 'title');
    expect(at('joining')).toBe('room-connecting');
    expect(at('lobby')).toBe('room-lobby');
    expect(at('results')).toBe('room-results');
    // The road is seen; the race menu is opened on top.
    expect(at('countdown')).toBeNull();
    expect(at('racing')).toBeNull();
  });

  it('shows a message for every way a room can fail, each with a way back to the title', () => {
    for (const problem of [...REASONS, 'unreachable', 'world'] as const) {
      expect(baseScreen(view({ problem }), 'title')).toBe('room-message');
      const { title, text, ways } = noticeOf(problem);
      expect(title).not.toBe('');
      expect(text).not.toBe('');
      expect(ways.at(-1)).toBe('title');
    }
    expect(noticeOf('limit').text).toMatch(/00:00 UTC.*Single player is not affected/);
    expect(noticeOf('unreachable').text).toMatch(/Single player is not affected/);
    expect(noticeOf('version').ways[0]).toBe('reload');
  });
});

describe('The lobby', () => {
  it('says what it waits for', () => {
    expect(lobbyStatus(room([player(0)]), 0)).toMatch(/^Waiting for one more player/);
    expect(lobbyStatus(room([player(0), player(1, { online: false })]), 0)).toMatch(/^P1 has lost the connection/);
    expect(lobbyStatus(room([player(0), player(1)]), 0)).toBe('Press Ready when you are.');
    expect(lobbyStatus(room([player(0), player(1, { ready: true })]), 0)).toBe('Everybody is waiting for you.');
    expect(lobbyStatus(room([player(0, { ready: true }), player(1)]), 0)).toBe('Waiting for P1 to press Ready.');
    expect(lobbyStatus(room([player(0, { ready: true }), player(1), player(2)]), 0)).toBe('Waiting for 2 players to press Ready.');
    expect(lobbyStatus(room([player(0, { ready: true }), player(1, { ready: true })]), 0)).toBe('Everybody is ready.');
  });

  it('applies no fewer places than there are players, and nothing over a lost line', () => {
    const three = room([player(0), player(1), player(2)]);
    const draft = { ...defaultSettings(), max: 2 };
    expect(toApply(draft, view({ room: three }))).toEqual({ ...draft, max: 3 });
    expect(toApply({ ...draft, max: 5 }, view({ room: three }))?.max).toBe(5);
    expect(toApply(draft, view({ room: three, reconnecting: true }))).toBeNull();
  });

  it('offers settings that the room accepts, on every circuit', () => {
    for (const track of CIRCUITS) expect(parseSettings({ ...defaultSettings(), track })).not.toBeNull();
    expect(raceFacts(defaultSettings()).map(([, value]) => value)).toEqual(['Market Loop', '3', 'Rain', 'Night', '8 players']);
  });
});

describe('Results', () => {
  const results: readonly Result[] = [
    { slot: 1, name: 'Bo', place: 1, time: 61_250, status: 'finished' },
    { slot: 0, name: 'Ada', place: 2, time: 62_000, status: 'finished' },
    { slot: 2, name: 'Cy', place: 3, time: null, status: 'dnf' },
    { slot: 3, name: 'Dee', place: null, time: null, status: 'unclassified' },
  ];

  it('gives the winner’s time, then the distance behind', () => {
    const rows = standings(results, { slot: 0, name: 'Ada' }, () => 'Car');
    expect(rows.map((r) => [r.place, r.time, r.you])).toEqual([
      ['1', '1:01.250', false], ['2', '+0.750', true], ['3', 'Did not finish', false], ['–', 'Not classified', false],
    ]);
  });

  it('names this player’s place', () => {
    const selves = [...results, { slot: 7, name: 'Eve' }];
    expect(selves.map((self) => headline(results, self))).toEqual(['You win', '2nd of 4', 'Not finished', 'Not classified', 'Race over']);
  });

  it('gives no line to somebody who joined afterwards, in the slot of one who left', () => {
    const late = { slot: 1, name: 'Eve' };
    expect(headline(results, late)).toBe('Race over');
    expect(standings(results, late, () => 'Car').some((row) => row.you)).toBe(false);
  });
});

describe('Codes, names and links', () => {
  it('takes a code however it is typed or pasted', () => {
    expect(codeFrom('abc-234')).toBe('ABC234');
    expect(codeFrom(' ab io01 cd ef gh')).toBe('ABCDEF');
    expect(codeFrom('https://veloxrace.pages.dev/?room=k2geb6')).toBe('K2GEB6');
    expect(codeFrom('')).toBe('');
  });

  it('has a name for somebody who types none, and keeps the one typed in the preferences', () => {
    expect(defaultName(0)).toBe('Driver 100');
    expect(defaultName(0xffff_ffff)).toMatch(/^Driver [1-9]\d\d$/);
    expect(defaultPreferences().name).toBe('');
    // A save from before there were names.
    expect(parsePreferences({ version: 2, units: 'mph' })).toMatchObject({ name: '', units: 'mph' });
    expect(parsePreferences({ version: 2, name: '  Ada\u0000  Lovelace the First of All ' }).name).toBe('Ada Lovelace the');
    expect(parsePreferences({ version: 2, name: 7 }).name).toBe('');
  });

  it('links to the page in use, or to the web from a copy on the player’s own computer', () => {
    const at = (hostname: string, origin = `https://${hostname}`) => ({ hostname, origin, pathname: '/' });
    expect(inviteLink('ABC234', at('veloxrace.pages.dev'), true)).toBe('https://veloxrace.pages.dev/?room=ABC234');
    expect(inviteLink('ABC234', at('127.0.0.1', 'http://127.0.0.1:47307'), true)).toBe('https://veloxrace.pages.dev/?room=ABC234');
    expect(inviteLink('ABC234', at('127.0.0.1', 'http://127.0.0.1:5173'), false)).toBe('http://127.0.0.1:5173/?room=ABC234');
  });
});

describe('An invitation', () => {
  const kept = new Map<string, string>();
  let address = '';

  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    });
    vi.stubGlobal('history', { replaceState: (_state: unknown, _title: string, url: string) => (address = url) });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('is taken out of the address and kept until it is used', () => {
    address = '';
    vi.stubGlobal('location', { search: '?room=abc234&weather=clear', pathname: '/' });
    takeInvite();
    expect(address).toBe('/?weather=clear');
    expect(readIntent()).toEqual({ join: 'abc234' });
    keepIntent({ create: true });
    expect(readIntent()).toEqual({ create: true });
    keepIntent(null);
    expect(readIntent()).toBeNull();
  });

  it('is nothing without a code in the address, or with something else in the store', () => {
    address = 'as it was';
    vi.stubGlobal('location', { search: '?weather=clear', pathname: '/' });
    takeInvite();
    expect(address).toBe('as it was');
    kept.set('nsr-invite', '{"join":5}');
    expect(readIntent()).toBeNull();
    kept.set('nsr-invite', 'not json');
    expect(readIntent()).toBeNull();
  });
});
