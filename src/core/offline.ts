/**
 * The page's side of the copy that opens the game without a connection: see offlineWorker.js, which the build writes out
 * as sw.js. Only for the built game. No imports: boot.ts loads this before anything else.
 */

/** False takes the copy away: see vite.config.ts. */
declare const __VELOX_OFFLINE__: boolean;

const PREFIX = 'nsr-shell-';
const STATE = `${PREFIX}state`;

/** Says which build the player has run last: the worker offers the copy of no other one. */
export async function noteBuild(): Promise<void> {
  const build = document.querySelector<HTMLMetaElement>('meta[name="velox-build"]')?.content;
  try {
    // A build without a name has no copy, so none may be offered after it.
    if (!build) {
      await caches.delete(STATE);
      return;
    }
    const state = await caches.open(STATE);
    // As in offlineWorker.js: Back, Forward or a restored tab may run an old page out of the browser's memory.
    const remembered = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'back_forward';
    if (remembered && (!(await state.match('newest')) || (await state.match(`build-${build}`)))) return;
    await state.put(`build-${build}`, new Response());
    await state.put('newest', new Response(build));
  } catch {
    // What could not be written must not stay as it was.
    await globalThis.caches?.delete(STATE).catch(() => {});
  }
}

/** Has the copy made, or taken away again if this build is without it. A browser that cannot do either just goes on. */
export async function keepOffline(wanted = __VELOX_OFFLINE__): Promise<void> {
  try {
    if (wanted) {
      // A registration that was on its way out, with a tab still open, comes back without sw.js being looked at.
      await (await navigator.serviceWorker.register('./sw.js')).update();
      return;
    }
    // The new sw.js does this as well; here in case it does not arrive.
    const scope = new URL('./', location.href).href;
    for (const registration of await navigator.serviceWorker.getRegistrations()) if (registration.scope === scope) await registration.unregister();
    for (const name of await caches.keys()) if (name.startsWith(PREFIX)) await caches.delete(name);
  } catch {
    // No service workers here, as in some private windows.
  }
}
