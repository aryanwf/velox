import files from 'virtual:game-files';
import { DownloadError, downloadFiles, forgetFiles, OfflineError, releaseFiles } from './core/download';
import { takeInvite } from './core/invite';
import { journey, routeAddress } from './core/journey';
import { passNoGpu } from './core/noGpu';
import { keepOffline, noteBuild } from './core/offline';
import { loadPreferences } from './core/preferences';
import { loading } from './core/progress';
import { isMissingPart, touchOnly, webglRenderer } from './core/support';
import { chipKind, chipName } from './ui/chipKind';
import { askNoChip, cannotDraw, lacksChip } from './ui/noGpu';
import './ui/ui.css';
import './ui/menu.css';

/** What a player's address may say. `trial` only changes how things are drawn. Everything else is for development: it could skip a race or fake a record. */
const FOR_PLAYERS = ['track', 'weather', 'time', 'trial'];
/** More with `?benchmark`, which plays on a store of its own and can fake nothing: see src/benchmark/. */
const FOR_BENCHMARK = ['benchmark', 'quality', 'size', 'seconds', 'warmup', 'settle'];
// Before the address is cut down to what a player may set.
takeInvite();
if (import.meta.env.PROD) {
  const query = new URLSearchParams(location.search);
  const allowed = query.has('benchmark') ? [...FOR_PLAYERS, ...FOR_BENCHMARK] : FOR_PLAYERS;
  for (const key of [...query.keys()]) if (!allowed.includes(key)) query.delete(key);
  const text = query.toString();
  // Before the game is loaded, because its parts read the address on their own.
  if (location.search !== (text && `?${text}`)) history.replaceState(null, '', location.pathname + (text && `?${text}`));
}

// Before the game can touch the saved game.
if (import.meta.env.PROD) void noteBuild();

// Small on purpose: it runs before the game has been downloaded. The markup is in index.html, which also puts the name
// and the outline of the route there when the player comes from another one.
const screen = document.querySelector<HTMLElement>('#boot')!;
const label = screen.querySelector<HTMLElement>('[role="status"]')!;
const banks = [...screen.querySelectorAll<HTMLElement>('.ticks')];

const BANK = 14;

loading.listen((share, text) => {
  const lit = Math.round(share * BANK * banks.length);
  // Fills the line above the ticks, or the outline of the route from its start.
  screen.style.setProperty('--share', String(share));
  banks.forEach((bank, i) => bank.style.setProperty('--lit', String(Math.min(BANK, Math.max(0, lit - i * BANK)))));
  if (label.textContent !== text) label.textContent = text;
});

function offer(text: string, address: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.className = 'item';
  button.textContent = text;
  button.addEventListener('click', () => location.replace(address));
  return button;
}

/** Holds a phone back before it downloads a game it cannot steer, once per visit. */
async function warnTouch(bytes: number): Promise<void> {
  const agreed = 'nsr-touch';
  try {
    if (!touchOnly((query) => matchMedia(query).matches) || sessionStorage.getItem(agreed)) return;
  } catch {
    // Without storage it asks every time.
  }
  label.textContent = 'Velox is played with a keyboard or a gamepad. Open it on a computer.';
  const button = document.createElement('button');
  button.className = 'item';
  button.textContent = `Load it anyway (${Math.round(bytes / 1e6)} MB)`;
  label.after(button);
  await new Promise((resolve) => button.addEventListener('click', resolve, { once: true }));
  button.remove();
  label.textContent = 'Loading';
  try {
    sessionStorage.setItem(agreed, '1');
  } catch {
    // See above.
  }
}

/** How a game without a graphics chip will start, for the button that goes on. */
function lightStart(): string {
  if (new URLSearchParams(location.search).has('benchmark')) return 'The benchmark keeps its standard settings and will take very long.';
  return loadPreferences().qualityChosen
    ? 'Starts with the quality you chose. A lower one may help.'
    : 'Starts with the lowest quality and automatic resolution, for this visit only.';
}

/** Frees the pictures that were decoded ahead, should the game not start. */
let dropPictures = (): void => {};

try {
  // Before anything is downloaded for nothing.
  const renderer = webglRenderer('webgl2');
  if (renderer === null) await cannotDraw(screen, lacksChip('WebGL2RenderingContext' in window, webglRenderer('webgl')));
  const everything = files.reduce((sum, [, bytes]) => sum + bytes, 0);
  await warnTouch(everything);
  if (chipKind(renderer!) === 'software') await passNoGpu(() => askNoChip(screen, chipName(renderer!) || renderer!, lightStart()));
  await downloadFiles(files, {
    progress: (received, total) => loading.download(received, total, everything),
    retrying: () => loading.note('The connection dropped. Trying again.'),
    notKept: () => loading.warn('This browser cannot keep the graphics, so the next visit downloads them again.'),
  });
  await loading.step('unpacking', 0, 0.14);
  // Before the game, which must not see the player's saved game in a benchmark.
  if (new URLSearchParams(location.search).has('benchmark')) (await import('./benchmark/setup')).setUp();
  const city = await import('./world/surfaceTextures');
  dropPictures = city.dropAhead;
  city.readAhead(location.search);
  await import('./main');
  releaseFiles();
  // Only now, so that it takes nothing from the first download. A benchmark is left alone.
  if (import.meta.env.PROD && !new URLSearchParams(location.search).has('benchmark')) setTimeout(() => void keepOffline(), 3000);
  // A frozen frame is there to be photographed.
  if (new URLSearchParams(location.search).has('t')) screen.remove();
  else {
    screen.inert = true;
    screen.toggleAttribute('data-done', true);
    setTimeout(() => screen.remove(), 700);
  }
} catch (error) {
  console.error(error);
  dropPictures();
  loading.stop();
  screen.toggleAttribute('data-failed', true);
  const offline = error instanceof OfflineError || !navigator.onLine;
  // What has arrived is kept, so this goes on where it stopped.
  if (offline) addEventListener('online', () => location.reload());
  label.textContent = /webgl/i.test(String(error))
    ? 'This browser cannot start WebGL 2, which the game needs. Turn on hardware acceleration in the browser settings, or try a current version of Chrome, Edge, Firefox or Safari.'
    : offline
      ? 'You are offline. The game needs a connection to download its graphics; it carries on as soon as you are back.'
      : error instanceof DownloadError
        ? `The graphics could not all be downloaded. Check the connection and try again.${error.kept ? ' What has arrived is kept.' : ''}`
        : `${journey ? journey.route : 'The game'} could not be loaded. Check the connection and try again.`;
  if (!offline && !(error instanceof DownloadError) && !isMissingPart(error) && !/webgl/i.test(String(error))) await forgetFiles();
  const retry = offer('Try again', location.href);
  label.after(retry, ...(new URLSearchParams(location.search).has('track') ? [offer('Back to the first route', routeAddress(null))] : []));
  retry.focus();
}
