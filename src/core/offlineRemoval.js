// sw.js of a build with the offline copy switched off (docs/DEVELOPMENT.md). It takes the place of the worker that kept
// the copy, removes the copy and then itself. It answers no request.

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('nsr-shell-')) await caches.delete(name);
    await self.registration.unregister();
  })());
});
