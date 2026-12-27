/**
 * The full screen on the loading page for a browser that draws without a graphics chip, or cannot draw at all. It is
 * shown before the game is downloaded, so it needs nothing of it.
 */
import { chipKind } from './chipKind';
import { h } from './dom';
import { NO_CHIP_STEPS } from './fixSteps';

interface Choice {
  readonly label: string;
  readonly note: string;
  run(): void;
}

/** Without WebGL 2: is a missing graphics chip the likely reason? Not for a browser that has never heard of it. */
export const lacksChip = (knowsWebGL2: boolean, webgl1: string | null): boolean =>
  knowsWebGL2 && (webgl1 === null || chipKind(webgl1) === 'software');

const checkAgain: Choice = { label: 'Check again', note: 'Reloads the page, once you have changed something.', run: () => location.reload() };

/** Arrow keys and a gamepad move between the buttons; the pad's first button presses. Returns how to stop. */
function steer(buttons: readonly HTMLButtonElement[]): () => void {
  const at = () => buttons.indexOf(document.activeElement as HTMLButtonElement);
  const move = (step: number): boolean => {
    const next = buttons[at() < 0 ? 0 : at() + step];
    next?.focus();
    return next !== undefined;
  };
  const key = (e: KeyboardEvent) => {
    const step = e.code === 'ArrowUp' || e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : 0;
    // At either end the key is left to scroll a small window.
    if (step !== 0 && move(step)) e.preventDefault();
  };
  addEventListener('keydown', key);

  const before = new Map<number, string>();
  const shown = performance.now();
  let frame = requestAnimationFrame(function poll() {
    frame = requestAnimationFrame(poll);
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const down = (...list: number[]) => list.some((i) => pad.buttons[i]?.pressed);
      const y = pad.axes[1] ?? 0;
      const now = down(0) ? 'press' : down(12, 14) || y < -0.5 ? 'up' : down(13, 15) || y > 0.5 ? 'down' : '';
      // What a pad holds when the screen appears was pressed for something else, such as Check again. A browser that
      // shows a pad only once a button is pressed shows it later, and that press counts.
      const last = before.get(pad.index) ?? (performance.now() - shown < 500 ? now : '');
      before.set(pad.index, now);
      if (last === now || now === '') continue;
      if (now === 'press') buttons[Math.max(0, at())]!.click();
      else move(now === 'up' ? -1 : 1);
    }
  });

  return () => {
    removeEventListener('keydown', key);
    cancelAnimationFrame(frame);
  };
}

/** Takes the place of what the loading page shows. Returns how to put that back. */
function present(screen: HTMLElement, title: string, body: readonly HTMLElement[], choices: readonly Choice[]): () => void {
  const header = screen.querySelector('header')!;
  const label = screen.getAttribute('aria-label')!;
  const buttons = choices.map(({ label, note, run }) => {
    const button = h('button', { type: 'button', class: 'item' }, h('span', {}, label), h('small', {}, note));
    button.addEventListener('click', run);
    return button;
  });
  const panel = h('div', { class: 'no-chip', role: 'alertdialog', 'aria-labelledby': 'no-chip-title', 'aria-describedby': 'no-chip-text' },
    h('h1', { class: 'heading', id: 'no-chip-title' }, title),
    h('div', { class: 'chip-text', id: 'no-chip-text' }, ...body),
    h('nav', { class: 'list' }, ...buttons),
  );
  header.hidden = true;
  screen.setAttribute('aria-label', title);
  screen.append(panel);
  const stop = steer(buttons);
  // A small window starts at its top, not at the button.
  buttons[0]!.focus({ preventScroll: true });
  return () => {
    stop();
    panel.remove();
    screen.setAttribute('aria-label', label);
    header.hidden = false;
  };
}

const steps = () => h('ol', {}, ...NO_CHIP_STEPS.map((line) => h('li', {}, line)));

/** Asks before anything is downloaded. Resolves when the player goes on; `start` says how the game will then start. */
export function askNoChip(screen: HTMLElement, chip: string, start: string): Promise<void> {
  return new Promise((resolve) => {
    const close = present(screen, 'No GPU found', [
      h('p', {}, 'Your browser found no graphics chip it can use. The game will be very slow, perhaps unplayable.'),
      h('p', { class: 'note chip-name' }, `The browser draws with: ${chip}`),
      h('p', {}, 'To fix it:'),
      steps(),
    ], [
      { label: 'Continue anyway', note: start, run: () => (close(), resolve()) },
      checkAgain,
    ]);
  });
}

/** Without WebGL 2 there is nothing to go on to, so this never resolves. */
export function cannotDraw(screen: HTMLElement, noChip: boolean): Promise<never> {
  present(screen, noChip ? 'No GPU found' : 'WebGL 2 is not available', [
    h('p', {}, noChip
      ? 'Your browser found no graphics chip it can use, and without one the game cannot run.'
      : 'The game needs WebGL 2, which this browser does not offer here. Try a current version of Chrome, Edge, Firefox or Safari.'),
    h('p', {}, noChip ? 'To fix it:' : 'If your browser is current:'),
    steps(),
  ], [checkAgain]);
  return new Promise(() => {});
}
