import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import { defaultVehicleConfig } from '../../src/core/vehicleConfig';
import {
  CIRCUITS, MAX_MESSAGE, MAX_PLAYERS, PROTOCOL_VERSION, cleanName, parseClientMessage, parseRoomCode, parseServerMessage, parseSettings, roomCode,
} from '../../src/net/protocol';
import { RELAY_BYTES, STATE_BYTES, carState, decodeState, encodeState } from '../../src/net/state';
import { SETTINGS, random } from './network';

const example = () => ({
  ...carState(), seq: 70, time: 7_199_999, s: 193_279.123, x: -6.95, yaw: 2.5, speed: 108.27, lateral: -31.4, yawRate: -2.125, steer: -0.6,
  throttle: 1, brake: 0.25, roll: -0.21, pitch: 0.12, bob: -0.2, slip: [0, 0.2, 0.8, 1], gear: -1, handbrake: true, reversing: true,
  damage: 0.5, hits: [1, 0, 0.4, 0.2, 0.6, 0.8],
});

describe('Car state on the wire', () => {
  it('comes back within the precision of each field', () => {
    const sent = example();
    const bytes = new Uint8Array(STATE_BYTES);
    encodeState(sent, bytes);
    const got = carState();
    expect(decodeState(bytes, got)).toBe(true);
    for (const key of ['seq', 'time', 'gear', 'handbrake', 'reversing'] as const) expect(got[key]).toBe(sent[key]);
    for (const [key, step] of [['s', 0.001], ['x', 0.01], ['yaw', 0.001], ['speed', 0.01], ['lateral', 0.01], ['yawRate', 0.001], ['steer', 0.01], ['throttle', 0.01], ['brake', 0.01], ['roll', 0.003], ['pitch', 0.002], ['bob', 0.01], ['damage', 0.01]] as const) {
      expect(Math.abs(got[key] - sent[key]), key).toBeLessThanOrEqual(step);
    }
    sent.slip.forEach((v, i) => expect(Math.abs(got.slip[i]! - v)).toBeLessThan(0.04));
    sent.hits.forEach((v, i) => expect(Math.abs(got.hits[i]! - v)).toBeLessThan(0.04));
  });

  it('wraps the heading and keeps wild values within their fields', () => {
    const bytes = new Uint8Array(STATE_BYTES);
    encodeState({ ...example(), yaw: 7, speed: 1e9, x: -Infinity, s: NaN, roll: NaN, throttle: 4, time: -5 }, bytes);
    const got = carState();
    decodeState(bytes, got);
    expect(got.yaw).toBeCloseTo(7 - 2 * Math.PI, 3);
    expect(got.speed).toBeCloseTo(327.67);
    expect(got.x).toBeCloseTo(-327.67);
    expect([got.s, got.roll, got.throttle, got.time]).toEqual([0, 0, 1, 0]);
  });

  it('refuses the wrong length and version, and reads anything else without harm', () => {
    const got = carState();
    const rng = new Rng(3);
    for (let i = 0; i < 2000; i++) {
      const junk = Uint8Array.from({ length: i % 50 }, () => rng.int(256));
      const taken = decodeState(junk, got);
      expect(taken).toBe((junk.length === STATE_BYTES || junk.length === RELAY_BYTES) && junk[0] === 1);
    }
    const full = Uint8Array.from({ length: STATE_BYTES }, () => 255);
    full[0] = 1;
    expect(decodeState(full, got)).toBe(true);
    for (const value of Object.values(got).flat()) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
    full[0] = 2;
    expect(decodeState(full, got)).toBe(false);
  });
});

describe('Messages', () => {
  const greeting = { t: 'join', v: PROTOCOL_VERSION, name: 'Ada', car: defaultVehicleConfig('gt') };

  it('accepts what a browser sends and drops what it does not know', () => {
    expect(parseClientMessage(JSON.stringify({ ...greeting, admin: true }))).toEqual(greeting);
    expect(parseClientMessage(JSON.stringify({ t: 'create', v: PROTOCOL_VERSION, name: 'Ada', car: {}, settings: SETTINGS }))).toMatchObject({ settings: SETTINGS });
    const odd = parseClientMessage(JSON.stringify({ ...greeting, car: { model: 'tank', wear: 9, number: '<b>' } }));
    expect(odd).toMatchObject({ car: { model: 'h7', wear: 1, number: '31' } });
  });

  it('carries a car’s wheels, in a message the room still takes', () => {
    const car = defaultVehicleConfig('muscle');
    car.parts = { ...car.parts, rims: 'paired', tyres: 'slick', rimSize: 'large' };
    car.wheelPaint = { rim: { color: '#b8913f', finish: 'metallic' }, caliper: '#24407a' };
    const text = JSON.stringify({ t: 'create', v: PROTOCOL_VERSION, name: 'W'.repeat(16), car, settings: SETTINGS });
    expect(text.length).toBeLessThan(MAX_MESSAGE);
    expect(parseClientMessage(text)).toMatchObject({ car });
    const room = { phase: 'lobby', settings: SETTINGS, seed: 1, stateRate: 20, host: 0, start: null, results: null, players: [{ slot: 0, name: 'Ada', car, ready: false, online: true, grid: 0, finish: null, out: null }] };
    expect(parseServerMessage(JSON.stringify({ t: 'room', room }))).toMatchObject({ room: { players: [{ car }] } });
    const odd = parseClientMessage(JSON.stringify({ ...greeting, car: { ...car, parts: { rims: 'turbine', rimSize: 9 }, wheelPaint: 'gold' } }));
    expect(odd).toMatchObject({ car: { parts: defaultVehicleConfig('muscle').parts, wheelPaint: { rim: null, caliper: null } } });
  });

  it('carries tint, underglow, lamps, cabin, spoiler and ride height, in a message the room still takes', () => {
    const car = defaultVehicleConfig('hyper');
    Object.assign(car, { glass: '#14325a', glow: '#18c8ff', head: '#ffc21a', interior: { dash: '#6b4a30', leather: '#c8b58c', belt: '#1d4fa8' } });
    car.parts = { ...car.parts, rims: 'paired', tyres: 'slick', rimSize: 'large', spoiler: 'none', ride: 'lowest' };
    car.wheelPaint = { rim: { color: '#b8913f', finish: 'metallic' }, caliper: '#24407a' };
    const text = JSON.stringify({ t: 'create', v: PROTOCOL_VERSION, name: 'W'.repeat(16), car, settings: SETTINGS });
    expect(text.length).toBeLessThan(MAX_MESSAGE);
    expect(parseClientMessage(text)).toMatchObject({ car });
    const room = { phase: 'lobby', settings: SETTINGS, seed: 1, stateRate: 20, host: 0, start: null, results: null, players: [{ slot: 0, name: 'Ada', car, ready: false, online: true, grid: 0, finish: null, out: null }] };
    expect(parseServerMessage(JSON.stringify({ t: 'room', room }))).toMatchObject({ room: { players: [{ car }] } });
  });

  it('tells another version apart from nonsense', () => {
    for (const t of ['create', 'join', 'resume']) expect(parseClientMessage(JSON.stringify({ t, v: 99 }))).toBe('version');
    expect(parseServerMessage(JSON.stringify({ t: 'welcome', v: 99 }))).toBe('version');
  });

  it('never throws and never guesses', () => {
    const nonsense = ['', '{', 'null', '7', '"join"', '[]', '{}', '{"t":1}', '{"t":"nope"}', '{"t":"ready","ready":"yes"}', '{"t":"ping","at":"now"}', '{"t":"ping","at":1e999}',
      `{"t":"resume","v":${PROTOCOL_VERSION},"token":"abc"}`, `{"t":"join","v":${PROTOCOL_VERSION},"car":7}`, '{"t":"car","car":null}', '{"t":"settings","settings":{}}', '{"__proto__":{"t":"leave"}}'];
    for (const text of nonsense) expect(parseClientMessage(text), text).toBeNull();
    const fromServer = ['{', '{"t":"room","room":{}}', '{"t":"room","room":null}', '{"t":"welcome","v":1}', '{"t":"pong","at":1}', '{"t":"error","code":"boom"}'];
    for (const text of fromServer) expect(parseServerMessage(text), text).toBeNull();
    const room = { phase: 'lobby', settings: SETTINGS, seed: 1, stateRate: 20, host: 0, start: null, players: [], results: null };
    expect(parseServerMessage(JSON.stringify({ t: 'room', room }))).not.toBeNull();
    const many = Array.from({ length: MAX_PLAYERS + 1 }, () => ({ slot: 0, name: '', car: {}, ready: false, online: true, grid: 0, finish: null, out: null }));
    for (const broken of [{ players: many }, { players: [{}] }, { stateRate: 500 }, { results: [{}] }, { phase: 'party' }, { start: 'soon' }]) {
      expect(parseServerMessage(JSON.stringify({ t: 'room', room: { ...room, ...broken } }))).toBeNull();
    }
  });

  it('keeps names short and visible', () => {
    expect(cleanName('  Ada\u202E\u200B\u0000 Love\nlace\u2066\uFEFF ')).toBe('Ada Love lace');
    expect(cleanName('\u3164\u115F\u200D')).toBe('');
    expect(cleanName('a'.repeat(40))).toHaveLength(16);
    expect(cleanName('e\u0301\u0301\u0301\u0301\u0301')).toBe('é\u0301\u0301');
    expect(cleanName('<img src=x>')).toBe('<img src=x>');
    expect(cleanName(12)).toBe('');
  });

  it('allows only closed city circuits and conditions the map can show', () => {
    for (const track of CIRCUITS) {
      expect(loadTrack(track).closed).toBe(true);
      expect(parseSettings({ ...SETTINGS, track })).not.toBeNull();
    }
    for (const wrong of [{ track: 'whitepine' }, { track: 'varnmoor' }, { track: 'proving' }, { track: '__proto__' }, { laps: 0 }, { laps: 21 }, { laps: 1.5 }, { max: 1 }, { max: 9 }, { weather: 'snowfall' }, { time: 'noon' }]) {
      expect(parseSettings({ ...SETTINGS, ...wrong }), JSON.stringify(wrong)).toBeNull();
    }
  });

  it('makes room codes that can be typed back', () => {
    const next = random(5);
    const codes = new Set(Array.from({ length: 500 }, () => roomCode(next)));
    expect(codes.size).toBe(500);
    for (const code of codes) expect(parseRoomCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `)).toBe(code);
    expect(parseRoomCode('ABCDE')).toBeNull();
    expect(parseRoomCode('ABCDE0')).toBeNull();
  });
});
