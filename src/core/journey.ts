import type { RaceSetup } from './ui';

/**
 * Going to another route reloads the page. This carries the player's choice across, so that the loading screen can
 * show where the trip goes and the race starts on arrival. index.html reads the same entry before any code has loaded.
 */
export interface Journey {
  readonly setup: RaceSetup;
  readonly map: string;
  readonly route: string;
  /** Outline of the route as an SVG path in a square of 100. */
  readonly path: string;
}

const STORE = 'nsr-journey';

function read(): Journey | null {
  try {
    const raw = sessionStorage.getItem(STORE);
    // Used once: a reload by the player starts at the title again.
    sessionStorage.removeItem(STORE);
    const journey = raw === null ? null : (JSON.parse(raw) as Partial<Journey> | null);
    return journey?.setup?.trackId ? (journey as Journey) : null;
  } catch {
    return null;
  }
}

/** The trip that led to this page, or null. */
export const journey = read();

/** The address of a route, and the conditions to load it in. Everything else in the address stays, such as the quality. */
export function routeAddress(trackId: string | null, condition: string | null = null, time: string | null = null): string {
  const query = new URLSearchParams(location.search);
  query.delete('start');
  if (trackId === null) query.delete('track');
  else query.set('track', trackId);
  if (condition === null) query.delete('weather');
  else query.set('weather', condition);
  if (time === null) query.delete('time');
  else query.set('time', time);
  const text = query.toString();
  return location.pathname + (text ? `?${text}` : '');
}

export function depart(next: Journey): void {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(next));
  } catch {
    // Without storage the route still loads, and the player starts from its title screen.
  }
  // Not a step in the browser's history: Back should leave the game, not go to the last route.
  location.replace(routeAddress(next.setup.trackId, next.setup.condition, next.setup.time));
}
