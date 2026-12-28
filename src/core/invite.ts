/**
 * What the player came to do online, kept in this tab until it is done or given up: an invitation from the address,
 * or a way on from a message that loads the page anew. boot.ts reads the address, so this imports nothing.
 */
const STORE = 'nsr-invite';

export type Intent = { readonly join: string } | { readonly create: true };

export function keepIntent(intent: Intent | null): void {
  try {
    if (intent) sessionStorage.setItem(STORE, JSON.stringify(intent));
    else sessionStorage.removeItem(STORE);
  } catch {
    // Without storage the player starts at the title.
  }
}

export function readIntent(): Intent | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as { join?: unknown; create?: unknown } | null;
    if (typeof raw?.join === 'string') return { join: raw.join };
    return raw?.create === true ? { create: true } : null;
  } catch {
    return null;
  }
}

/** Moves `?room=CODE` out of the address, so that a later load does not take it for a new invitation. */
export function takeInvite(): void {
  const query = new URLSearchParams(location.search);
  const code = query.get('room');
  if (code === null) return;
  // Kept as it came, if not too long: the join screen reads it as it reads typing.
  keepIntent({ join: code.slice(0, 40) });
  query.delete('room');
  const text = query.toString();
  history.replaceState(null, '', location.pathname + (text && `?${text}`));
}
