/** What a player can do about slow graphics, for the loading page and the settings. No imports: see src/boot.ts. */

export const RESTART = 'Close the browser completely, then open it and the game again.';

/** For a browser that draws without a graphics chip. */
export const NO_CHIP_STEPS: readonly string[] = [
  'Open the settings of your browser and turn on graphics acceleration, also called hardware acceleration.',
  RESTART,
  'Still the same? Install the newest graphics driver for your computer.',
];
