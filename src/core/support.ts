/** What a browser or a device lacks for the game. No imports: the loading screen needs this before anything else. */

/**
 * The name the browser gives the graphics chip, '' when it gives none, or null when it cannot start that version of
 * WebGL at all. Asked the way the game asks, so that a computer with two chips answers with the same one.
 */
export function webglRenderer(version: 'webgl2' | 'webgl'): string | null {
  const gl = document.createElement('canvas').getContext(version, { powerPreference: 'high-performance' }) as WebGLRenderingContext | null;
  if (gl === null) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  // Browsers allow only a few of these at once, and the game wants its own.
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/** A phone or a tablet with nothing but its screen to steer with. `matches` answers a media query. */
export const touchOnly = (matches: (query: string) => boolean): boolean => matches('(pointer: coarse)') && !matches('(any-pointer: fine)');

/**
 * A part of the game's code did not arrive, in the words of Chrome, Firefox, Safari and Vite. A newer version put online
 * while the page was open does that. The graphics that are kept are not to blame.
 */
export const isMissingPart = (error: unknown): boolean =>
  /dynamically imported module|importing a module script failed|unable to preload/i.test(String(error));
