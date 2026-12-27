/** Every model and picture under src/, made at build time: see vite.config.ts. */
declare module 'virtual:game-files' {
  const files: readonly import('./download').GameFile[];
  export default files;
}
