/** Every model and picture under src/, made at build time: see vite.config.ts. */
declare module 'virtual:game-files' {
  const files: readonly import('./download').GameFile[];
  export default files;
  /** The address of each track's racing lines, by track id. Empty on the development server: see bakedLines.ts. */
  export const lines: Readonly<Record<string, string>>;
}
