/**
 * The website with its Function in `wrangler pages dev`, bound to the real Worker in `wrangler dev`, on this machine:
 * static files as before, /room/ through the binding, and only multiplayer gone when the Worker is.
 */
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SITE, Table, until } from './players';
import { SERVER, remove, start, temporary, type Running } from './wrangler';

const ROOMS = 18789;
const PAGES = 18790;
const ROOT = join(SERVER, '..');
const INDEX = '<!doctype html><title>site</title>';

let folder = '';
let site = '';
let worker: Running;
let pages: Running;
const table = new Table(PAGES);

const serve = (functions: string) => start(['pages', 'dev', site, '--service', 'ROOMS=nsr-rooms', '--persist-to', join(folder, 'pages')], PAGES, folder, functions);
const get = (path: string, headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${PAGES}${path}`, { headers, redirect: 'manual' });
const room = async (headers: Record<string, string> = { Origin: SITE }) => {
  const answer = await get('/room/ABCDEF', headers);
  return [answer.status, await answer.text()];
};
/**
 * With the Host of another address, which fetch() would not send. The origin is this machine's: wrangler rewrites one
 * that matches the Host.
 */
const asHost = (host: string) =>
  new Promise<[number, string]>((done, failed) => {
    const sent = request({ host: '127.0.0.1', port: PAGES, path: '/room/ABCDEF', headers: { Host: host, Origin: 'http://localhost:5274' } });
    sent.on('response', (response) => {
      let text = '';
      response.on('data', (data) => (text += data)).on('end', () => done([response.statusCode!, text]));
    });
    sent.on('error', failed).end();
  });

async function statics() {
  const index = await get('/');
  expect([index.status, await index.text()]).toEqual([200, INDEX]);
  expect(index.headers.get('x-content-type-options')).toBe('nosniff');
  expect(index.headers.get('x-robots-tag')).toBe('noindex');
  const asset = await get('/assets/app-1a2b.js');
  expect(asset.status).toBe(200);
  expect(asset.headers.get('cache-control')).toContain('immutable');
  for (const path of ['/no-such-page', '/assets/no-such-file.js']) {
    const missing = await get(path);
    expect(missing.status, path).toBe(404);
    expect(await missing.text()).toBe(await readFile(join(ROOT, 'public', '404.html'), 'utf8'));
    expect(missing.headers.get('cache-control') ?? '').not.toContain('immutable');
  }
}

beforeAll(async () => {
  folder = await temporary();
  // The files that make the site behave as it does, around a page and an asset that stand for the game.
  site = join(folder, 'site');
  await mkdir(join(site, 'assets'), { recursive: true });
  await cp(join(ROOT, 'public'), site, { recursive: true });
  await writeFile(join(site, 'index.html'), INDEX);
  await writeFile(join(site, 'assets', 'app-1a2b.js'), 'export {};');
  worker = await start(['dev', '--config', 'wrangler.jsonc', '--persist-to', join(folder, 'rooms')], ROOMS, folder);
  pages = await serve(join(SERVER, 'pages'));
}, 200_000);

afterAll(async () => {
  table.end();
  await pages?.stop();
  await worker?.stop();
  await remove(folder);
});

describe('The website with its Function', () => {
  it('serves static files and missing pages as before', statics);

  it('passes /room/ on to the rooms, for its own origins and addresses only', async () => {
    expect(await room()).toEqual([426, 'WebSocket only.']);
    expect(await room({ Origin: 'http://localhost:5274' })).toEqual([426, 'WebSocket only.']);
    expect(await room({ Origin: 'https://example.org' })).toEqual([403, 'Not from this origin.']);
    expect(await room({})).toEqual([403, 'Not from this origin.']);
    expect(await asHost('veloxrace.pages.dev')).toEqual([426, 'WebSocket only.']);
    expect(await asHost('1a2b3c4d.veloxrace.pages.dev')).toEqual([403, 'There are no rooms at this address.']);
  });

  it('carries a race through the service binding', async () => {
    const players = await table.room(2);
    table.ready();
    await table.all('racing', 15_000);
    await until('cars arrive', () => players.every((p) => p.seen.size === 1 && p.traffic.statesReceived > 40), 10_000);
    table.end();
  });

  it('gives production the binding and previews none', async () => {
    // By wrangler's own reading of the configuration. It is installed here only, hence the roundabout import.
    const path = join(SERVER, 'node_modules', 'wrangler', 'wrangler-dist', 'cli.js');
    const { unstable_readConfig } = await import(path);
    const services = (env?: string) => unstable_readConfig({ config: join(SERVER, 'pages', 'wrangler.jsonc'), env }).services;
    expect(services('production')).toEqual([{ binding: 'ROOMS', service: 'nsr-rooms' }]);
    expect(services('preview')).toEqual([]);
    expect(services() ?? []).toEqual([]);
  });

  it('keeps serving the site when the rooms are gone, and says so for /room/', async () => {
    await worker.stop();
    await statics();
    expect(await room()).toEqual([503, 'The race server cannot be reached.']);
    const player = table.create('alone', 100, {}, PAGES);
    await until('it is said', () => player.link.problem !== null);
    expect(player.link.problem).toBe('unreachable');
  });

  it('runs the Function for /room/ and for nothing else', async () => {
    await pages.stop();
    const copy = join(folder, 'functions-copy');
    await cp(join(SERVER, 'pages'), copy, { recursive: true, filter: (from) => !from.includes('.wrangler') });
    // A middleware would run for every path, were it not for _routes.json.
    await writeFile(
      join(copy, 'functions', '_middleware.ts'),
      "export async function onRequest({ next }) { const passed = await next(); const answer = new Response(passed.body, passed); answer.headers.set('x-function', 'ran'); return answer; }",
    );
    pages = await serve(copy);
    expect((await get('/room/ABCDEF', { Origin: SITE })).headers.get('x-function')).toBe('ran');
    // Pages counts the bare /room as part of /room/*.
    for (const path of ['/', '/assets/app-1a2b.js', '/no-such-page', '/rooms/x', '/roomy']) expect((await get(path)).headers.get('x-function'), path).toBeNull();
  });
});
