/**
 * Runs before anything of the game is loaded, when the address asks for the benchmark. The game then finds a store that
 * starts empty and is forgotten with the page, so the player's career, save and settings are out of its reach.
 */
import { defaultPreferences, savePreferences } from '../core/preferences';
import { holdBack } from './input';
import { dropPictures } from './pictures';
import { dropCarry, readOptions, sceneAddress, SCENES, takeCarry, type Carry, type Options } from './plan';
import { memoryStorage, replaceLocalStorage } from './storage';

export interface BenchmarkPage {
  readonly options: Options;
  /** What the scenes before this one have found. */
  readonly carry: Carry;
}

export const VERSION = typeof __VELOX_COMMIT__ === 'string' ? __VELOX_COMMIT__ : 'unknown';

/** Null when this page runs no benchmark. */
export let page: BenchmarkPage | null = null;

/** Back to the normal game, with the player's own saved game. */
export function leave(): void {
  dropCarry(() => sessionStorage);
  void dropPictures().then(() => location.replace(location.pathname));
}

export function setUp(): void {
  if (!replaceLocalStorage(window, memoryStorage())) {
    console.warn('No benchmark: this browser does not let the saved game be set aside.');
    history.replaceState(null, '', location.pathname);
    return;
  }
  // The same on every machine: the standard settings, but a picture that neither shrinks nor follows the system's wishes.
  savePreferences({ ...defaultPreferences(), dynamicResolution: false, reducedMotion: 'off', vibration: 0, frameRate: 'off' });
  // Reputation enough to enter every event.
  localStorage.setItem('nsr-save', JSON.stringify({ reputation: 1000 }));
  const options = readOptions(location.search);
  const carry = takeCarry(() => sessionStorage, options, VERSION, Date.now());
  // A new run: the pictures of the one before go.
  if (carry.results.length === 0) void dropPictures();
  history.replaceState(null, '', sceneAddress(location.pathname, options, SCENES[carry.results.length]!));
  page = { options, carry };
  // From the loading screen to the result.
  holdBack(leave);
}
