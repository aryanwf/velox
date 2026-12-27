/**
 * The Worker nsr-rooms. It has no public address: the website passes /room/<code> on to it (../pages). Whatever is
 * turned away here has touched no object.
 */
import { parseRoomCode } from '../../src/net/protocol';
import { originAllowed } from '../origin';
import type { Env } from './env';

export { LedgerObject } from './ledger-object';
export { RoomObject } from './room-object';

const plain = (status: number, text: string) => new Response(text, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const code = /^\/room\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1];
    if (code === undefined || parseRoomCode(code) !== code) return plain(404, 'No such address.');
    if (!originAllowed(request.headers.get('Origin'), env.ALLOWED_ORIGINS)) return plain(403, 'Not from this origin.');
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return plain(426, 'WebSocket only.');
    try {
      return await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
    } catch {
      return plain(503, 'The room cannot be reached.');
    }
  },
};
