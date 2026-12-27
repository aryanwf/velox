/** What the benchmark shows: a small box while it drives, and the result. */
import { h } from '../ui/dom';
import { cells, comparisonText, HEADINGS, noiseCells, sceneNotes, WHICH_IS_BETTER } from './comparison';
import { gamepads, hearEscape, hearKeys } from './input';
import { SCENES, type Carry, type Options } from './plan';
import { biggest, cardText, remarks, reportText, triangleText, type Machine, type SceneResult } from './report';
import { pictureViewer, type PictureSet } from './viewer';
import './benchmark.css';

const button = (label: string, run: () => void) => {
  const el = h('button', { type: 'button' }, label);
  el.addEventListener('click', run);
  return el;
};

/** Buttons of a standard gamepad that have gone down since the last call. */
export function padPresses(): () => number[] {
  let held: boolean[] = [];
  return () => {
    const pad = gamepads().find((p) => p?.connected && p.mapping === 'standard');
    const now = pad?.buttons.map((b) => b.value > 0.5) ?? [];
    const pressed = now.flatMap((down, i) => (down && !held[i] ? [i] : []));
    held = now;
    return pressed;
  };
}

export interface RunningBox {
  /** `share` 0..1 of the current scene. */
  show(text: string, share: number): void;
  remove(): void;
}

export function runningBox(stop: () => void, note = ''): RunningBox {
  const text = h('p', { role: 'status' });
  const bar = h('progress', { max: '1', value: '0' });
  const words = note ? h('div', {}, text, h('small', {}, note)) : text;
  const el = h('div', { class: 'benchmark-running' }, words, bar, button('Stop (Esc)', stop));
  document.body.append(el);
  return {
    show(label, share) {
      if (text.textContent !== label) text.textContent = label;
      bar.value = share;
    },
    remove: () => el.remove(),
  };
}

/** Takes the place of the running box when the run has thrown, so that it does not sit there for good. */
export function failedBox(back: () => void): void {
  document.querySelector('.benchmark-running')?.remove();
  runningBox(back, 'There is no result. Press Stop to go back to the game.').show('Something went wrong and the run stopped.', 0);
  const presses = padPresses();
  presses();
  const poll = () => {
    if (presses().some((pressed) => pressed === 1 || pressed === 9)) back();
    else requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
}

export interface ResultActions {
  again(): void;
  back(): void;
}

function measurementTable(machine: Machine, results: readonly SceneResult[]): HTMLElement {
  const rows = results.map((result) => {
    const scene = SCENES.find((s) => s.id === result.id);
    const m = result.measured;
    const cells = m
      ? [m.fps.toFixed(1), m.low.toFixed(1), `${m.frame.median.toFixed(1)} / ${m.frame.p95.toFixed(1)}`, `${m.cpu.median.toFixed(1)} / ${m.cpu.p95.toFixed(1)}`, cardText(m.card)]
      : ['not measured', '', '', '', ''];
    const notes = [
      ...(m ? [`${Math.round(m.calls)} draws, ${triangleText(m.triangles)} triangles`] : []),
      ...(m?.card ? [biggest(m.card.passes, 4).map(([pass, time]) => `${pass} ${time.toFixed(1)} ms`).join(', ')] : []),
      ...remarks(result, machine.refresh),
    ].filter(Boolean);
    return h('tbody', {},
      h('tr', {}, h('th', { scope: 'row' }, scene?.name ?? result.id), ...cells.map((cell) => h('td', {}, cell))),
      h('tr', { class: 'notes' }, h('td', { colspan: '6' }, notes.join(' · '))),
    );
  });
  const head = h('tr', {}, ...['Scene', 'fps', '1% low', 'Frame ms', 'Processor ms', 'Card ms'].map((t) => h('th', { scope: 'col' }, t)));
  return h('table', {}, h('thead', {}, head), ...rows);
}

/** The table of the text, a part for each scene. */
function comparisonTable(machine: Machine, results: readonly SceneResult[]): HTMLElement {
  const bodies = results.map((result) => {
    const rows = result.comparison?.rows ?? [];
    const row = (name: string, values: readonly string[]) => h('tr', {}, h('th', { scope: 'row' }, name), ...values.map((value) => h('td', {}, value)));
    return h('tbody', {},
      h('tr', {}, h('th', { scope: 'rowgroup', colspan: '5' }, SCENES.find((s) => s.id === result.id)?.name ?? result.id)),
      ...rows.map((one) => row(one.name, cells(one, rows[0]!))),
      ...(rows[0] ? [row('noise', noiseCells(rows[0]))] : []),
      h('tr', { class: 'notes' }, h('td', { colspan: '5' }, sceneNotes(result, machine.refresh).join(' · '))),
    );
  });
  const head = h('tr', {}, ...['', ...HEADINGS].map((t) => h('th', { scope: 'col' }, t)));
  return h('table', { class: 'rows' }, h('thead', {}, head), ...bodies);
}

export function resultScreen(machine: Machine, options: Options, { results, startedOver }: Carry, problem: string, actions: ResultActions, pictures: readonly PictureSet[] = []): void {
  const report = options.compare
    ? comparisonText(machine, options, results, startedOver, pictures.length > 0)
    : reportText(machine, options, results, startedOver);
  const text = h('textarea', { readonly: '', rows: String(report.split('\n').length + 1), 'aria-label': 'Result as text', spellcheck: 'false' });
  text.value = report;
  const status = h('p', { class: 'copied', role: 'status' });
  const select = () => {
    text.focus();
    text.select();
  };
  const copy = button('Copy result', () => {
    const byHand = () => {
      select();
      // The older way still works where the clipboard is refused.
      const done = document.execCommand('copy');
      status.textContent = done ? 'Copied. Paste it into the chat.' : 'The text is selected: press Ctrl+C (on a Mac, Cmd+C) to copy it.';
      if (done) copy.focus();
    };
    if (!navigator.clipboard) return byHand();
    navigator.clipboard.writeText(report).then(() => (status.textContent = 'Copied. Paste it into the chat.'), byHand);
  });
  const viewer = pictures.length > 0 ? pictureViewer(pictures, () => compare!.focus({ preventScroll: true })) : null;
  const compare = viewer && button('Compare pictures', () => viewer.open());
  const table = options.compare ? comparisonTable(machine, results) : measurementTable(machine, results);
  const intro = options.compare
    ? `Press Copy result and paste it into the chat.${viewer ? ' Then press Compare pictures.' : ''} Card and processor time: the mean per frame without the slowest hundredth. ${WHICH_IS_BETTER}`
    : 'Press Copy result and paste it into the chat. Times are the middle one and the one that 95 % of frames stay under.';
  const buttons = [copy, ...(compare ? [compare] : []), button('Run again', actions.again), button('Back to the game', actions.back)];
  const el = h('section', { class: 'benchmark-result', 'aria-label': 'Benchmark result' },
    h('h1', {}, 'Velox benchmark'),
    h('p', {}, problem || intro),
    h('nav', {}, ...buttons),
    status,
    table,
    text,
  );
  document.body.append(el, ...(viewer ? [viewer.element] : []));
  hearEscape(() => {
    if (!viewer?.shown) return false;
    viewer.close();
    return true;
  });
  copy.focus({ preventScroll: true });

  const move = (by: number) => {
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[at < 0 ? 0 : (at + by + buttons.length) % buttons.length]!.focus({ preventScroll: true });
  };
  const scroll = (by: number) => el.scrollBy({ top: by * el.clientHeight * 0.3 });
  hearKeys((e) => {
    if (viewer?.shown) {
      // The browser's own shortcuts stay. Space would otherwise press whichever button has the focus.
      if (!e.ctrlKey && !e.metaKey && !e.altKey && viewer.key(e.code)) e.preventDefault();
      return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') move(e.code === 'ArrowLeft' ? -1 : 1);
    else if ((e.code === 'ArrowUp' || e.code === 'ArrowDown') && document.activeElement !== text) scroll(e.code === 'ArrowUp' ? -1 : 1);
    else return;
    e.preventDefault();
  });
  const presses = padPresses();
  // What is held as the screen appears does not count.
  presses();
  const poll = () => {
    requestAnimationFrame(poll);
    for (const pressed of presses()) {
      if (viewer?.shown) viewer.pad(pressed);
      else if (pressed === 0) (document.activeElement as HTMLElement | null)?.click();
      else if (pressed === 1) actions.back();
      else if (pressed === 14 || pressed === 15) move(pressed === 14 ? -1 : 1);
      else if (pressed === 12 || pressed === 13) scroll(pressed === 12 ? -1 : 1);
    }
  };
  requestAnimationFrame(poll);
}
