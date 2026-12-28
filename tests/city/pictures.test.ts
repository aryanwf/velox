import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

/** A page that counts what is asked for, decoded and closed. A file whose address holds `broken` does not arrive. */
async function open(broken?: string) {
  vi.resetModules();
  const asked: string[] = [];
  let decoded = 0;
  let closed = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    return new Response(new Uint8Array(1), { status: broken && url.includes(broken) ? 404 : 200 });
  });
  vi.stubGlobal('createImageBitmap', async () => {
    decoded++;
    return { width: 1024, height: 1024, close: () => closed++ };
  });
  const pixels = { data: new Uint8ClampedArray(1024 * 1024 * 4) };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage: () => {}, getImageData: () => pixels }) }) });
  const city = await import('../../src/world/surfaceTextures');
  return { city, asked, decoded: () => decoded, closed: () => closed };
}

it('reads ahead every picture of the city and no other, and none a second time', async () => {
  const { city, asked, decoded, closed } = await open();
  city.readAhead('?track=copperyard');
  const early = [...asked];
  await city.loadSurfaceTextures();
  expect(asked).toEqual(early);
  expect(new Set(asked).size).toBe(asked.length);
  expect(decoded()).toBe(asked.length);
  // Nothing is left over.
  const before = closed();
  city.dropAhead();
  await new Promise((resolve) => setTimeout(resolve));
  expect(closed()).toBe(before);
});

it('reads nothing ahead on the other maps', async () => {
  const { city, asked } = await open();
  city.readAhead('?track=whitepine');
  city.readAhead('?track=varnmoor');
  expect(asked).toEqual([]);
});

it('tells whoever loads the city of a picture that did not arrive, and frees the others if nobody does', async () => {
  const broken = await open('wall0');
  broken.city.readAhead('');
  await new Promise((resolve) => setTimeout(resolve));
  await expect(broken.city.loadSurfaceTextures()).rejects.toThrow('HTTP 404');

  const unused = await open('wall0');
  unused.city.readAhead('');
  await new Promise((resolve) => setTimeout(resolve));
  unused.city.dropAhead();
  await new Promise((resolve) => setTimeout(resolve));
  expect(unused.closed()).toBe(unused.decoded());
});
