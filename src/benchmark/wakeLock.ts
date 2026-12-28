/**
 * Keeps the screen on, as far as the browser can, until the returned function is called. The browser lets go of its lock
 * when the window is hidden, so it is asked for again.
 */
export function keepAwake(): () => void {
  const locks = navigator.wakeLock as WakeLock | undefined;
  if (!locks) return () => {};
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  let over = false;
  const ask = (): void => {
    if (over || asking || document.hidden || (lock && !lock.released)) return;
    asking = true;
    locks.request('screen').then(
      (got) => {
        asking = false;
        if (over) return void got.release();
        lock = got;
        got.addEventListener('release', ask);
      },
      () => (asking = false),
    );
  };
  document.addEventListener('visibilitychange', ask);
  ask();
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release();
  };
}
