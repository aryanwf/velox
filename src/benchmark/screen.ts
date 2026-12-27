/** What the benchmark shows: a small box while it drives, and the result. */
import { h } from '../ui/dom';
import { SCENES, type Options } from './plan';
import { biggest, cardText, remarks, reportText, triangleText, type Machine, type SceneResult } from './report';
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
    const pad = navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard');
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

export function runningBox(stop: () => void): RunningBox {
  const text = h('p', { role: 'status' });
  const bar = h('progress', { max: '1', value: '0' });
  const el = h('div', { class: 'benchmark-running' }, text, bar, button('Stop (Esc)', stop));
  document.body.append(el);
  return {
    show(label, share) {
      if (text.textContent !== label) text.textContent = label;
      bar.value = share;
    },
    remove: () => el.remove(),
  };
}

export interface ResultActions {
  again(): void;
  back(): void;
}

export function resultScreen(machine: Machine, options: Options, results: readonly SceneResult[], problem: string, actions: ResultActions): void {
  const report = reportText(machine, options, results);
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
  const buttons = [copy, button('Run again', actions.again), button('Back to the game', actions.back)];
  const el = h('section', { class: 'benchmark-result', 'aria-label': 'Benchmark result' },
    h('h1', {}, 'Velox benchmark'),
    h('p', {}, problem || 'Press Copy result and paste it into the chat. Times are the middle one and the one that 95 % of frames stay under.'),
    h('nav', {}, ...buttons),
    status,
    h('table', {}, h('thead', {}, head), ...rows),
    text,
  );
  document.body.append(el);
  copy.focus({ preventScroll: true });

  const move = (by: number) => {
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[at < 0 ? 0 : (at + by + buttons.length) % buttons.length]!.focus({ preventScroll: true });
  };
  const scroll = (by: number) => el.scrollBy({ top: by * el.clientHeight * 0.3 });
  window.addEventListener('keydown', (e) => {
    // The game behind is not to hear anything. What the browser does with a key stays.
    e.stopImmediatePropagation();
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') move(e.code === 'ArrowLeft' ? -1 : 1);
    else if ((e.code === 'ArrowUp' || e.code === 'ArrowDown') && document.activeElement !== text) scroll(e.code === 'ArrowUp' ? -1 : 1);
    else return;
    e.preventDefault();
  }, true);
  const presses = padPresses();
  // What is held as the screen appears does not count.
  presses();
  const poll = () => {
    requestAnimationFrame(poll);
    for (const pressed of presses()) {
      if (pressed === 0) (document.activeElement as HTMLElement | null)?.click();
      else if (pressed === 1) actions.back();
      else if (pressed === 14 || pressed === 15) move(pressed === 14 ? -1 : 1);
      else if (pressed === 12 || pressed === 13) scroll(pressed === 12 ? -1 : 1);
    }
  };
  requestAnimationFrame(poll);
}
