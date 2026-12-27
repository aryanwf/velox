import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RETRY, RoomLink } from '../../src/net/link';
import { PROTOCOL_VERSION, type Reason, type ServerMessage } from '../../src/net/protocol';
import type { Transport } from '../../src/net/session';
import { ROOM_SERVER, socketTransport } from '../../src/net/socket';
import { SETTINGS, car, random } from './network';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A WebSocket that does what the test says. */
class Fake {
  static last: Fake;
  readyState = 0;
  binaryType = 'blob';
  sent: unknown[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(readonly url: string) {
    Fake.last = this;
  }
  send(data: unknown): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
  open(): void {
    this.readyState = 1;
    this.onopen!();
  }
}

function socket() {
  const transport = socketTransport('ws://rooms/ABCDEF', Fake as unknown as typeof WebSocket);
  const lost = vi.fn();
  transport.onClose = lost;
  return { transport, lost, line: Fake.last };
}

const ping = JSON.stringify({ t: 'ping', at: 1 });

describe('The connection to a room', () => {
  it('goes to the site unless told otherwise', () => {
    expect(ROOM_SERVER).toBe('wss://veloxrace.pages.dev/room/');
  });

  it('holds what is said until the line is open, but no car states', () => {
    const { transport, line } = socket();
    transport.send('greeting');
    transport.send(new Uint8Array(34));
    transport.send(ping);
    expect(line.sent).toEqual([]);
    line.open();
    expect(line.sent).toEqual(['greeting', ping]);
    expect(line.binaryType).toBe('arraybuffer');
  });

  it('gets a goodbye out before closing a line that was coming back', () => {
    const resume = JSON.stringify({ t: 'resume', v: 1, token: 'a' });
    const leave = JSON.stringify({ t: 'leave' });
    const back = socket();
    back.transport.send(resume);
    back.transport.send(leave);
    back.transport.close();
    expect(back.line.closed).toBe(false);
    back.line.open();
    expect(back.line.sent).toEqual([resume, leave]);
    expect(back.line.closed).toBe(true);
    expect(back.lost).not.toHaveBeenCalled();
    // Nobody has a seat to give back who never had one.
    const first = socket();
    first.transport.send(JSON.stringify({ t: 'join' }));
    first.transport.send(leave);
    first.transport.close();
    expect(first.line.closed).toBe(true);
  });

  it('says once that the line is lost, and nothing after close()', () => {
    const { lost, line } = socket();
    line.onerror!();
    line.onclose!();
    expect(lost).toHaveBeenCalledTimes(1);
    const other = socket();
    other.transport.close();
    other.line.onclose!();
    other.transport.send('late');
    expect(other.line.closed).toBe(true);
    expect(other.lost).not.toHaveBeenCalled();
  });

  it('closes a line that never opens, or on which a ping stays unanswered', () => {
    const never = socket();
    vi.advanceTimersByTime(11_000);
    expect(never.lost).toHaveBeenCalledTimes(1);
    expect(never.line.closed).toBe(true);

    const { transport, lost, line } = socket();
    line.open();
    line.onmessage!({ data: '{}' });
    // Nothing is expected, so silence is fine.
    vi.advanceTimersByTime(60_000);
    expect(lost).not.toHaveBeenCalled();
    transport.send(ping);
    vi.advanceTimersByTime(7000);
    line.onmessage!({ data: '{}' });
    transport.send(ping);
    vi.advanceTimersByTime(7000);
    expect(lost).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4000);
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('does not throw when there is no way to connect at all', async () => {
    const lost = vi.fn();
    const transport = socketTransport('nonsense', class { constructor() { throw new SyntaxError('no'); } } as unknown as typeof WebSocket);
    transport.onClose = lost;
    transport.send('greeting');
    await Promise.resolve();
    expect(lost).toHaveBeenCalledTimes(1);
  });
});

/** Lines that the test answers or drops. */
function lines() {
  const all: { url: string; sent: Record<string, unknown>[]; transport: Transport }[] = [];
  const open = (url: string): Transport => {
    const sent: Record<string, unknown>[] = [];
    const transport: Transport = { send: (data) => void sent.push(JSON.parse(data as string)), close: () => {}, onMessage: null, onClose: null };
    all.push({ url, sent, transport });
    return transport;
  };
  const last = () => all.at(-1)!;
  const tell = (message: ServerMessage) => last().transport.onMessage!(JSON.stringify(message));
  return {
    all,
    open,
    drop: () => last().transport.onClose!(),
    refuse: (code: Reason) => tell({ t: 'error', code }),
    admit() {
      tell({ t: 'welcome', v: PROTOCOL_VERSION, slot: 0, token: 'a'.repeat(32), now: 0, stateRate: 20, you: null });
      tell({ t: 'room', room: { phase: 'lobby', settings: SETTINGS, seed: 1, stateRate: 20, host: 0, start: null, players: [], results: null } });
    },
  };
}

describe('A link to a room', () => {
  const options = (net: ReturnType<typeof lines>) => ({ server: 'ws://rooms/', open: net.open, random: random() });

  it('makes a room under a code of its own, and another code if that is taken', () => {
    const net = lines();
    const link = RoomLink.create('Ada', car(), SETTINGS, options(net));
    expect(net.all[0]!.url).toBe(`ws://rooms/${link.code}`);
    expect(net.all[0]!.sent[0]).toMatchObject({ t: 'create', name: 'Ada' });
    const first = link.code;
    net.refuse('taken');
    expect(link.code).not.toBe(first);
    expect(net.all[1]!.url).toBe(`ws://rooms/${link.code}`);
    net.refuse('taken');
    net.refuse('taken');
    expect(net.all).toHaveLength(3);
    expect(link.problem).toBe('taken');
  });

  it('says plainly when the server was never reached, and does not try again', () => {
    const net = lines();
    const link = RoomLink.join('ABCDEF', 'Bo', car(), options(net));
    net.drop();
    vi.advanceTimersByTime(120_000);
    expect(link.problem).toBe('unreachable');
    expect(net.all).toHaveLength(1);
  });

  it('comes back with its token, waiting longer each time, and gives up', () => {
    const net = lines();
    const link = RoomLink.join('ABCDEF', 'Bo', car(), options(net));
    net.admit();
    const changed = vi.fn();
    link.onChange = changed;
    for (const [i, wait] of RETRY.entries()) {
      net.drop();
      expect(link.reconnecting).toBe(true);
      vi.advanceTimersByTime(wait - 1);
      expect(net.all).toHaveLength(i + 1);
      vi.advanceTimersByTime(1);
      expect(net.all[i + 1]!.sent[0]).toMatchObject({ t: 'resume', token: 'a'.repeat(32) });
    }
    expect(link.problem).toBeNull();
    net.drop();
    expect(link.problem).toBe('lost');
    expect(link.reconnecting).toBe(false);
    expect(changed).toHaveBeenCalled();
  });

  it('starts the waits afresh after it was back, but not without end', () => {
    const net = lines();
    const link = RoomLink.join('ABCDEF', 'Bo', car(), options(net));
    for (let i = 0; i < 20 && !link.problem; i++) {
      net.admit();
      net.drop();
      vi.advanceTimersByTime(RETRY[0]);
    }
    expect(link.problem).toBe('lost');
    expect(net.all).toHaveLength(13);
  });

  it('stops at a refusal, and on leaving', () => {
    const net = lines();
    const link = RoomLink.join('ABCDEF', 'Bo', car(), options(net));
    net.admit();
    net.drop();
    vi.advanceTimersByTime(RETRY[0]);
    net.refuse('token');
    expect(link.problem).toBe('token');

    const gone = RoomLink.join('ABCDEF', 'Cy', car(), options(net));
    net.admit();
    net.drop();
    gone.leave();
    // One line more, to say goodbye with the token, and no further tries.
    expect(net.all[3]!.sent.map((m) => m['t'])).toEqual(['resume', 'leave']);
    vi.advanceTimersByTime(120_000);
    expect(net.all).toHaveLength(4);
    expect(gone.problem).toBe('closed');

    // Left while the new line is still on its way.
    const slow = RoomLink.join('ABCDEF', 'Di', car(), options(net));
    net.admit();
    net.drop();
    vi.advanceTimersByTime(RETRY[0]);
    slow.leave();
    expect(net.all.at(-1)!.sent.map((m) => m['t'])).toEqual(['resume', 'leave']);
    expect(slow.problem).toBe('closed');
  });
});
