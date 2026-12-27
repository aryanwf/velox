/** The connection to a room over a WebSocket. */
import type { Transport } from './session';

/** Where the rooms are, the room code goes behind it. For development: VITE_ROOM_SERVER=ws://127.0.0.1:8788/room/ */
export const ROOM_SERVER: string = import.meta.env['VITE_ROOM_SERVER'] || 'wss://veloxrace.pages.dev/room/';

/** A greeting or ping that nothing has followed for this many ticks, of TICK ms each, means the line is dead. */
const TICK = 2000;
const SILENT = 5;
const OPEN = 1;

/**
 * Never throws. What is said before the line is open waits for it, except car states, which would be old by then.
 * A lost or dead line calls onClose once; close() does not.
 */
export function socketTransport(url: string, Socket: new (url: string) => WebSocket = WebSocket): Transport {
  let socket: WebSocket | null = null;
  let queue: string[] = [];
  let done = false;
  // The greeting is due from the start, so a line that never opens counts as dead too.
  let waiting = true;
  let quiet = 0;
  // Ticks are counted, not time: a machine that slept does not take that for silence.
  const timer = setInterval(() => {
    if (waiting && ++quiet >= SILENT) lose();
  }, TICK);
  const finish = () => {
    if (done) return;
    done = true;
    clearInterval(timer);
    queue = [];
    try {
      socket?.close();
    } catch {
      // Nothing to close.
    }
  };
  const lose = () => {
    if (done) return;
    finish();
    transport.onClose?.();
  };
  const transport: Transport = {
    send(data) {
      if (done) return;
      if (typeof data === 'string' && data.startsWith('{"t":"ping"')) waiting = true;
      if (socket?.readyState !== OPEN) {
        if (typeof data === 'string') queue.push(data);
        return;
      }
      try {
        socket.send(data as string | Uint8Array<ArrayBuffer>);
      } catch {
        lose();
      }
    },
    close: finish,
    onMessage: null,
    onClose: null,
  };
  try {
    socket = new Socket(url);
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
      for (const data of queue.splice(0)) transport.send(data);
    };
    socket.onmessage = ({ data }) => {
      if (done) return;
      waiting = false;
      quiet = 0;
      transport.onMessage?.(data as string | ArrayBuffer);
    };
    socket.onclose = socket.onerror = lose;
  } catch {
    // Once the caller has set onClose.
    queueMicrotask(lose);
  }
  return transport;
}
