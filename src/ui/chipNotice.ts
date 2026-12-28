import { chipKind, chipName } from './chipKind';
import { h } from './dom';
import { NO_CHIP_STEPS, RESTART } from './fixSteps';
import { heading, item, type MenuHost, type Screen } from './screens';

/** A chip the player should hear about. */
export interface SlowChip {
  readonly name: string;
  readonly kind: 'software' | 'built-in';
}

const STORE = 'nsr-chip-notice';
let dismissedNow = '';

export function slowChip(renderer: string): SlowChip | null {
  const kind = chipKind(renderer);
  return kind === 'software' || kind === 'built-in' ? { name: chipName(renderer) || renderer, kind } : null;
}

/** For this chip only: another one is news again. */
function dismissed(chip: SlowChip): boolean {
  try {
    return localStorage.getItem(STORE) === chip.name || dismissedNow === chip.name;
  } catch {
    return dismissedNow === chip.name;
  }
}

function dismiss(chip: SlowChip): void {
  dismissedNow = chip.name;
  try {
    localStorage.setItem(STORE, chip.name);
  } catch {
    // Private windows may refuse storage; the notice then returns with the next visit.
  }
}

/** What the title screen says in its corner. Without any chip the loading page has said it already. */
export function chipLine(host: MenuHost, chip: SlowChip): { readonly el: HTMLElement; refresh(): void } {
  const el = item('Running on built-in graphics', () => host.show('chip'), 'If your computer has a separate graphics card, see how to use it.');
  el.classList.add('chip-line');
  return { el, refresh: () => (el.hidden = dismissed(chip)) };
}

export function chipScreen(host: MenuHost, chip: SlowChip): Screen {
  const steps = (...lines: string[]) => h('ol', {}, ...lines.map((line) => h('li', {}, line)));
  const text = chip.kind === 'software'
    ? [
        h('p', {}, 'The browser is drawing the game without the help of a graphics chip, so it will be very slow.'),
        steps(...NO_CHIP_STEPS),
      ]
    : [
        h('p', {}, 'The game is drawn by the graphics built into the processor, and may run slowly.'),
        h('p', {}, 'If your computer has a separate graphics card, Windows can let the browser use it:'),
        steps(
          'Open Windows Settings > System > Display > Graphics.',
          'Choose your browser. Add it to the list first if it is missing.',
          'Set its graphics preference to High performance and save. Some versions show this under Options.',
          RESTART,
        ),
        h('p', {}, 'Without a separate card there is nothing to switch. A lower quality under Settings, Graphics may help.'),
      ];
  const never = item('Do not show this again', () => {
    dismiss(chip);
    host.back();
  });
  const back = item('Back', () => host.back());
  return {
    el: h('section', { class: 'screen wide chip', 'aria-label': 'Graphics chip' },
      heading(chip.kind === 'software' ? 'No GPU found' : 'Built-in graphics'),
      h('div', { class: 'chip-text' }, h('p', { class: 'note' }, `Graphics chip: ${chip.name}`), ...text),
      h('nav', { class: 'list' }, back, never),
    ),
    open() {
      // Without a chip there is nothing on the title screen to put away.
      never.hidden = chip.kind === 'software' || dismissed(chip);
    },
    focus: () => back.focus(),
  };
}
