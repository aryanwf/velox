/** What stands before the rooms: the website's Function and the rule for origins. */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { originAllowed } from '../../server/origin';
import { onRequest } from '../../server/pages/functions/room/[code]';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const call = async (url: string, origin: string | null, rooms?: (request: Request) => Promise<Response>) => {
  const request = new Request(url, origin === null ? {} : { headers: { Origin: origin } });
  const answer = await onRequest({ request, env: rooms ? { ROOMS: { fetch: rooms } } : {} });
  return [answer.status, await answer.text()];
};

const SITE = 'https://veloxrace.pages.dev';
const ROOM = `${SITE}/room/ABCDEF`;
const answers = (status: number, text: string) => vi.fn(async () => new Response(text, { status }));

describe('The website’s Function', () => {
  it('passes the request on and gives back the answer', async () => {
    const rooms = answers(426, 'WebSocket only.');
    for (const origin of [SITE, 'http://127.0.0.1:5274', 'http://localhost']) expect(await call(ROOM, origin, rooms)).toEqual([426, 'WebSocket only.']);
    expect(await call('http://127.0.0.1:8788/room/ABCDEF', SITE, rooms)).toEqual([426, 'WebSocket only.']);
    expect(rooms).toHaveBeenCalledTimes(4);
  });

  it('lets no foreign page and no preview address through', async () => {
    const rooms = answers(426, '');
    for (const origin of [null, 'https://example.org', `${SITE}.example.org`, 'https://1a2b.veloxrace.pages.dev', 'http://localhost.example.org']) {
      expect((await call(ROOM, origin, rooms))[0], String(origin)).toBe(403);
    }
    expect(await call('https://1a2b.veloxrace.pages.dev/room/ABCDEF', SITE, rooms)).toEqual([403, 'There are no rooms at this address.']);
    expect(rooms).not.toHaveBeenCalled();
  });

  it('turns every failure behind it into one plain answer', async () => {
    const plain = [503, 'The race server cannot be reached.'];
    expect(await call(ROOM, SITE)).toEqual(plain);
    expect(await call(ROOM, SITE, () => Promise.reject(new Error('over the limit')))).toEqual(plain);
    expect(await call(ROOM, SITE, answers(500, 'a stack trace'))).toEqual(plain);
  });

  it('is the only thing that runs as a Function, by the route list of the site', () => {
    expect(JSON.parse(read('public/_routes.json'))).toEqual({ version: 1, include: ['/room/*'], exclude: [] });
  });
});

describe('The rooms’ rule for origins', () => {
  const allowed = /"ALLOWED_ORIGINS": "([^"]+)"/.exec(read('server/wrangler.jsonc'))![1]!;

  it('takes the site, and this machine on any port', () => {
    for (const origin of [SITE, 'http://127.0.0.1', 'http://127.0.0.1:5274', 'http://localhost:5173']) expect(originAllowed(origin, allowed), origin).toBe(true);
  });

  it('takes nothing else', () => {
    for (const origin of [null, '', 'null', 'http://veloxrace.pages.dev', `${SITE}:8443`, 'https://1a2b.veloxrace.pages.dev', 'https://localhost:5173', 'http://localhost.example.org', 'http://127.0.0.1:80@example.org', 'http://127.0.0.1:x']) {
      expect(originAllowed(origin, allowed), String(origin)).toBe(false);
    }
  });
});
