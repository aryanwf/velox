/** A store that lasts as long as the page, so that a benchmark run can neither read nor write the player's. */
export function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
  };
}

/** Puts `storage` in the place of `localStorage` for everything on the page. False when the browser does not allow it. */
export function replaceLocalStorage(scope: object, storage: Storage): boolean {
  try {
    Object.defineProperty(scope, 'localStorage', { configurable: true, value: storage });
    return (scope as { localStorage?: Storage }).localStorage === storage;
  } catch {
    return false;
  }
}
