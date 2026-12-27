/** The pictures of a comparison, kept over the reloads between maps until the next run or the way back to the game. */
const STORE = 'nsr-benchmark-pictures';

const key = (scene: string, variant: string) => new URL(`nsr-picture/${scene}/${variant}`, location.href).pathname;

/** False when this browser cannot keep it. */
export async function keepPicture(scene: string, variant: string, picture: Blob | null): Promise<boolean> {
  try {
    if (!picture) return false;
    await (await caches.open(STORE)).put(key(scene, variant), new Response(picture));
    return true;
  } catch {
    return false;
  }
}

export async function readPicture(scene: string, variant: string): Promise<Blob | null> {
  try {
    return (await (await (await caches.open(STORE)).match(key(scene, variant)))?.blob()) ?? null;
  } catch {
    return null;
  }
}

export async function dropPictures(): Promise<void> {
  try {
    await caches.delete(STORE);
  } catch {
    // Nothing is kept here.
  }
}
