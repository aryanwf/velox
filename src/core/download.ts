/**
 * The graphics: all of them are downloaded before the game starts, several at once, and kept on this device, so that
 * later visits download only what has changed. No imports: the loading screen needs this before anything else.
 */

/** Address, size and content hash of one file. The list is made at build time: see vite.config.ts. */
export type GameFile = readonly [url: string, bytes: number, hash: string];

export interface DownloadListener {
  /** Bytes that have arrived of those that had to be downloaded. Neither number ever goes back. */
  progress(received: number, total: number): void;
  /** The connection dropped; the file is asked for again in a moment. */
  retrying(): void;
  /** A file that had to be downloaded cannot be kept here, so a later visit downloads it again. */
  notKept(): void;
}

export class OfflineError extends Error {
  override readonly name = 'OfflineError';
}

/** A file did not arrive, after several tries. `kept` tells whether the others stay on this device. */
export class DownloadError extends Error {
  override readonly name = 'DownloadError';
  constructor(cause: unknown, readonly kept: boolean) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

const CACHE = 'nsr-files';
const AT_ONCE = 6;
const TRIES = 4;
/** A download that brings nothing for this long has failed. */
const STALLED_AFTER = 20_000;

const blobs = new Map<string, Blob>();
const objects = new Map<string, string>();

/** Where to read a file from: its download, if there is one, otherwise the address itself. */
export function fileUrl(url: string): string {
  const blob = blobs.get(url);
  if (!blob) return url;
  let object = objects.get(url);
  if (!object) objects.set(url, (object = URL.createObjectURL(blob)));
  return object;
}

/**
 * An address of a file that is read after the start: releaseFiles() leaves it alone. Whoever reads it revokes it.
 */
export function holdFile(url: string): string {
  const blob = blobs.get(url);
  return blob ? URL.createObjectURL(blob) : url;
}

/** Once everything has been read. */
export function releaseFiles(): void {
  for (const object of objects.values()) URL.revokeObjectURL(object);
  objects.clear();
  blobs.clear();
}

/** Null where the browser does not keep files, such as in some private windows. Everything then stays in memory. */
async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE);
  } catch {
    return null;
  }
}

/** For a start that failed: a kept file may be the reason, so the next try downloads all of them again. */
export async function forgetFiles(): Promise<void> {
  try {
    await caches.delete(CACHE);
  } catch {
    // Nothing is kept here.
  }
}

export async function downloadFiles(files: readonly GameFile[], listener: DownloadListener): Promise<void> {
  const cache = await openCache();
  const keyOf = ([url, , hash]: GameFile) => new URL(`${url}${url.includes('?') ? '&' : '?'}v=${hash}`, location.href).href;
  const kept = new Set((await cache?.keys().catch(() => []))?.map((request) => request.url));
  // What an earlier version of the game left behind goes first: its room may be needed.
  const wanted = new Set(files.map(keyOf));
  await Promise.all([...kept].filter((key) => !wanted.has(key)).map((key) => cache!.delete(key))).catch(() => {});
  const missing: GameFile[] = [];
  await Promise.all(files.map(async (file) => {
    const [url, bytes] = file;
    const key = keyOf(file);
    if (kept.has(key)) {
      try {
        const blob = await (await cache!.match(key))!.blob();
        if (blob.size === bytes) {
          blobs.set(url, blob);
          return;
        }
      } catch {
        // Damaged or gone: download it again.
      }
    }
    missing.push(file);
  }));

  const total = missing.reduce((sum, [, bytes]) => sum + bytes, 0);
  const arrived = missing.map(() => 0);
  let shown = 0;
  const report = () => {
    shown = Math.max(shown, arrived.reduce((sum, bytes) => sum + bytes, 0));
    listener.progress(shown, total);
  };
  if (total > 0) report();
  if (total > 0 && !cache) listener.notKept();

  const stop = new AbortController();
  let next = 0;
  const work = async () => {
    for (let i = next++; i < missing.length; i = next++) {
      const file = missing[i]!;
      const blob = await fetchFile(file, stop.signal, listener, cache !== null, (bytes) => {
        arrived[i] = bytes;
        report();
      });
      blobs.set(file[0], blob);
      try {
        await cache?.put(keyOf(file), new Response(blob, { headers: { 'Content-Type': blob.type } }));
      } catch {
        // No room on the device: the file is downloaded again next time.
        listener.notKept();
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, work));
  } catch (error) {
    stop.abort();
    throw error;
  }
}

async function fetchFile(
  [url, bytes]: GameFile,
  stop: AbortSignal,
  listener: DownloadListener,
  isKept: boolean,
  arrived: (bytes: number) => void,
): Promise<Blob> {
  for (let attempt = 1; ; attempt++) {
    const stalled = new AbortController();
    const abort = () => stalled.abort();
    stop.addEventListener('abort', abort);
    let timer = setTimeout(abort, STALLED_AFTER);
    try {
      stop.throwIfAborted();
      // Once in Cache Storage is enough: the browser's other memory need not hold it as well.
      const response = await fetch(url, { signal: stalled.signal, cache: isKept ? 'no-store' : 'default' });
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      const reader = response.body!.getReader();
      const parts: Uint8Array<ArrayBuffer>[] = [];
      let got = 0;
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        clearTimeout(timer);
        timer = setTimeout(abort, STALLED_AFTER);
        parts.push(part.value);
        got += part.value.length;
        arrived(Math.min(got, bytes));
      }
      // Counted after unpacking, so this also holds where the server compresses.
      if (got !== bytes) throw new Error(`${url}: ${got} of ${bytes} bytes`);
      return new Blob(parts, { type: response.headers.get('Content-Type') ?? '' });
    } catch (error) {
      if (stop.aborted) throw error;
      if (!navigator.onLine) throw new OfflineError(`Offline: ${url}`);
      if (attempt === TRIES) throw new DownloadError(error, isKept);
      listener.retrying();
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    } finally {
      clearTimeout(timer);
      stop.removeEventListener('abort', abort);
    }
  }
}
