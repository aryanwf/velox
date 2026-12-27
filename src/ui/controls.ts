import { h, Ticks } from './dom';

/** One line of settings: a name, and a control on the right. The whole line is the target. */
function line(label: string, note: string, value: HTMLElement): HTMLDivElement {
  const name = h('span', { class: 'name' }, label);
  if (note) name.append(h('small', {}, note));
  return h('div', { class: 'line', tabindex: '0', 'data-adjust': '' }, name, value);
}

const onAdjust = (el: HTMLElement, run: (step: number) => void) =>
  el.addEventListener('adjust', (e) => run((e as CustomEvent<number>).detail));

/** Calls `run` with 0..1 while the pointer is dragged across. */
function dragged(el: HTMLElement, run: (share: number) => void): void {
  const at = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    run((e.clientX - r.left) / r.width);
  };
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    at(e);
  });
  el.addEventListener('pointermove', (e) => el.hasPointerCapture(e.pointerId) && at(e));
}

export interface Control {
  readonly el: HTMLElement;
  /** Shows the value again after something else changed it. */
  refresh(): void;
}

/** A share from 0 to `max`, shown as a bank of ticks. */
export function slider(label: string, get: () => number, set: (value: number) => void, options: { max?: number; note?: string } = {}): Control {
  const { max = 1, note = '' } = options;
  const COUNT = 20;
  const ticks = new Ticks(COUNT);
  const text = h('output');
  const el = line(label, note, h('div', { class: 'slider' }, ticks.el, text));
  el.setAttribute('role', 'slider');
  el.setAttribute('data-enter', '');
  el.setAttribute('aria-label', label);
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '100');
  const refresh = () => {
    const share = get() / max;
    ticks.set(share);
    text.textContent = share <= 0 ? 'Off' : `${Math.round(share * 100)} %`;
    el.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    el.setAttribute('aria-valuetext', text.textContent);
  };
  const to = (share: number) => {
    // Whole ticks, so that what is shown is what is set.
    set((Math.round(Math.min(1, Math.max(0, share)) * COUNT) / COUNT) * max);
    refresh();
  };
  onAdjust(el, (step) => to(get() / max + step / COUNT));
  dragged(ticks.el, to);
  refresh();
  return { el, refresh };
}

/** A number with its unit, moved in steps. `ends` say what less and more do. */
export function stepper(
  label: string,
  range: { readonly min: number; readonly max: number; readonly step: number },
  get: () => number,
  set: (value: number) => void,
  format: (value: number) => string,
  ends?: readonly [low: string, high: string],
): Control {
  const COUNT = 20;
  const ticks = new Ticks(COUNT);
  const text = h('output');
  const scale = ends ? h('div', { class: 'scale' }, ticks.el, h('small', {}, h('span', {}, ends[0]), h('span', {}, ends[1]))) : ticks.el;
  const el = line(label, '', h('div', { class: 'slider' }, scale, text));
  el.setAttribute('role', 'slider');
  el.setAttribute('data-enter', '');
  el.setAttribute('aria-label', label);
  el.setAttribute('aria-valuemin', String(range.min));
  el.setAttribute('aria-valuemax', String(range.max));
  const refresh = () => {
    const value = get();
    ticks.set((value - range.min) / (range.max - range.min));
    text.textContent = format(value);
    el.setAttribute('aria-valuenow', String(value));
    el.setAttribute('aria-valuetext', text.textContent);
  };
  const to = (value: number) => {
    const steps = Math.round((Math.min(range.max, Math.max(range.min, value)) - range.min) / range.step);
    set(range.min + steps * range.step);
    refresh();
  };
  onAdjust(el, (step) => to(get() + step * range.step));
  dragged(ticks.el, (share) => to(range.min + share * (range.max - range.min)));
  refresh();
  return { el, refresh };
}

/** One of a few named options. Left and right step through them; a click or Enter takes the next one. */
export function choice<T extends string>(
  label: string,
  options: readonly (readonly [value: T, label: string])[],
  get: () => T,
  set: (value: T) => void,
  note = '',
  /** Enter, before it moves on: returns true when it did something else, such as buying what is shown. */
  confirm: () => boolean = () => false,
  /** A word under the value, such as its price. */
  status: () => string = () => '',
): Control {
  const text = h('output');
  const arrow = (step: -1 | 1, path: string) => {
    const el = h('span', { class: 'arrow', 'aria-hidden': 'true' });
    el.innerHTML = `<svg class="icon" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      move(step);
    });
    return el;
  };
  const under = h('small');
  const el = line(label, note, h('div', { class: 'choice' }, arrow(-1, 'M15 5l-7 7 7 7'), h('div', { class: 'value' }, text, under), arrow(1, 'M9 5l7 7-7 7')));
  el.setAttribute('role', 'button');
  const refresh = () => {
    text.textContent = options.find(([value]) => value === get())?.[1] ?? '';
    under.textContent = status();
    under.hidden = under.textContent === '';
    el.setAttribute('aria-label', [`${label}: ${text.textContent}`, under.textContent].filter(Boolean).join(', '));
  };
  const move = (step: number) => {
    const at = options.findIndex(([value]) => value === get());
    set(options[(at + step + options.length) % options.length]![0]);
    refresh();
  };
  onAdjust(el, move);
  const press = () => {
    if (!confirm()) move(1);
  };
  el.addEventListener('click', press);
  el.addEventListener('keydown', (e) => {
    if (e.repeat || (e.code !== 'Enter' && e.code !== 'Space')) return;
    e.preventDefault();
    press();
  });
  refresh();
  return { el, refresh };
}

export const toggle = (label: string, get: () => boolean, set: (on: boolean) => void, note = ''): Control =>
  choice(label, [['off', 'Off'], ['on', 'On']], () => (get() ? 'on' : 'off'), (value) => set(value === 'on'), note);

/** A row of tabs with one page each. Q, E and the shoulder buttons change the page from anywhere. */
export class Tabs {
  readonly bar = h('div', { class: 'tabs', role: 'tablist' });
  readonly body = h('div', { class: 'pages' });
  private readonly pages: { name: string; button: HTMLButtonElement; page: HTMLElement }[] = [];
  private at = 0;

  constructor(private readonly changed: (name: string) => void = () => {}) {}

  add(name: string, page: HTMLElement): void {
    const index = this.pages.length;
    const button = h('button', { type: 'button', class: 'tab', role: 'tab' }, name);
    button.addEventListener('click', () => this.show(index));
    page.setAttribute('role', 'tabpanel');
    this.pages.push({ name, button, page });
    this.bar.append(button);
    this.body.append(page);
  }

  get current(): string {
    return this.pages[this.at]!.name;
  }

  show(index: number): void {
    this.at = index;
    this.pages.forEach(({ button, page }, i) => {
      button.setAttribute('aria-selected', String(i === index));
      page.hidden = i !== index;
    });
    this.body.scrollTop = 0;
    this.changed(this.current);
  }

  step(by: -1 | 1): void {
    const { length } = this.pages;
    this.show((this.at + by + length) % length);
    this.focus();
  }

  get names(): string[] {
    return this.pages.map((p) => p.name);
  }

  private controls(): HTMLElement[] {
    const now = this.pages[this.at];
    return now ? [...now.page.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]')].filter((el) => !el.closest('[hidden]')) : [];
  }

  /** The first control of the page, rather than the tab above it. */
  focus(): void {
    (this.controls()[0] ?? this.pages[this.at]?.button)?.focus();
  }

  /** Which control of the page is highlighted, or -1. */
  focusedIndex(): number {
    return this.controls().indexOf(document.activeElement as HTMLElement);
  }

  focusAt(index: number): void {
    this.controls()[index]?.focus();
  }
}
