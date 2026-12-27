import { journey, routeAddress } from './core/journey';
import { loading } from './core/progress';
import './ui/ui.css';
import './ui/menu.css';

/** What a player's address may say. Everything else is for development: it could skip a race or fake a record. */
const FOR_PLAYERS = ['track', 'weather', 'time'];
if (import.meta.env.PROD) {
  const query = new URLSearchParams(location.search);
  for (const key of [...query.keys()]) if (!FOR_PLAYERS.includes(key)) query.delete(key);
  const text = query.toString();
  // Before the game is loaded, because its parts read the address on their own.
  if (location.search !== (text && `?${text}`)) history.replaceState(null, '', location.pathname + (text && `?${text}`));
}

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

try {
  await import('./main');
  // A frozen frame is there to be photographed.
  if (new URLSearchParams(location.search).has('t')) screen.remove();
  else {
    screen.inert = true;
    screen.toggleAttribute('data-done', true);
    setTimeout(() => screen.remove(), 700);
  }
} catch (error) {
  console.error(error);
  screen.toggleAttribute('data-failed', true);
  label.textContent = /webgl/i.test(String(error))
    ? 'This browser cannot start WebGL 2, which the game needs. Turn on hardware acceleration in the browser settings, or try a current version of Chrome.'
    : `${journey ? journey.route : 'The game'} could not be loaded. Check the connection and try again.`;
  const retry = offer('Try again', location.href);
  label.after(retry, ...(new URLSearchParams(location.search).has('track') ? [offer('Back to the first route', routeAddress(null))] : []));
  retry.focus();
}
