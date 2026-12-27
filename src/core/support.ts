/** What a browser or a device lacks for the game. No imports: the loading screen needs this before anything else. */

export function hasWebGL2(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  // Browsers allow only a few of these at once, and the game wants its own.
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

/** A phone or a tablet with nothing but its screen to steer with. `matches` answers a media query. */
export const touchOnly = (matches: (query: string) => boolean): boolean => matches('(pointer: coarse)') && !matches('(any-pointer: fine)');

/**
 * A part of the game's code did not arrive, in the words of Chrome, Firefox, Safari and Vite. A newer version put online
 * while the page was open does that. The graphics that are kept are not to blame.
 */
export const isMissingPart = (error: unknown): boolean =>
  /dynamically imported module|importing a module script failed|unable to preload/i.test(String(error));
