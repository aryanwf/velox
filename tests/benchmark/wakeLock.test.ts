import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepAwake } from '../../src/benchmark/wakeLock';

afterEach(() => vi.unstubAllGlobals());

const settled = () => new Promise((resolve) => setTimeout(resolve));

function browser() {
  const locks: { released: boolean; lose(): void; release(): Promise<void> }[] = [];
  const request = vi.fn(async () => {
    let lost = () => {};
    const lock = {
      released: false,
      addEventListener: (_: string, listener: () => void) => void (lost = listener),
      lose() {
        lock.released = true;
        lost();
      },
      release: async () => lock.lose(),
    };
    locks.push(lock);
    return lock;
  });
  let changed = () => {};
  const page = { hidden: false, addEventListener: (_: string, listener: () => void) => void (changed = listener), removeEventListener: () => void (changed = () => {}) };
  vi.stubGlobal('navigator', { wakeLock: { request } });
  vi.stubGlobal('document', page);
  return { locks, request, page, change: () => changed() };
}

describe('keeping the screen on', () => {
  it('asks again when the lock is lost, once the window can be seen, and lets go at the end', async () => {
    const { locks, request, page, change } = browser();
    const release = keepAwake();
    await settled();
    expect(request).toHaveBeenCalledTimes(1);

    locks[0]!.lose();
    await settled();
    expect(request).toHaveBeenCalledTimes(2);

    page.hidden = true;
    locks[1]!.lose();
    change();
    expect(request).toHaveBeenCalledTimes(2);
    page.hidden = false;
    change();
    await settled();
    expect(request).toHaveBeenCalledTimes(3);

    release();
    change();
    await settled();
    expect(locks[2]!.released).toBe(true);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('does without where the browser cannot or will not', async () => {
    vi.stubGlobal('navigator', {});
    expect(() => keepAwake()()).not.toThrow();
    const { request } = browser();
    request.mockRejectedValue(new Error('low battery'));
    const release = keepAwake();
    await settled();
    expect(() => release()).not.toThrow();
  });
});
