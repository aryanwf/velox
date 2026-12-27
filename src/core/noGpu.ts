/** Going on without a graphics chip: asked once a visit, also across the reload that a change of map makes. */

/** scripts/browser.mjs writes this entry too, so that the scripts are not asked and keep their settings. */
const STORE = 'nsr-no-gpu';
const PLAYER = 'player';

/** The player has chosen, in this visit, to play although there is no graphics chip. */
export let wentOn = false;

/** Resolves when the game may load: at once if the visit has its answer, otherwise when `ask` does. */
export async function passNoGpu(ask: () => Promise<void>): Promise<void> {
  let answer: string | null = null;
  try {
    answer = sessionStorage.getItem(STORE);
  } catch {
    // Without storage it asks on every page.
  }
  if (answer === null) {
    await ask();
    answer = PLAYER;
    try {
      sessionStorage.setItem(STORE, answer);
    } catch {
      // See above.
    }
  }
  wentOn = answer === PLAYER;
}
