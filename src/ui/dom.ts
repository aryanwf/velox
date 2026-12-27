/** Builds an element with attributes and children. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, string>> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

/** Shows a number as text and touches the page only when the number changes. */
export class Reading {
  readonly node = document.createTextNode('');
  private last = Number.NaN;

  constructor(private readonly format: (value: number) => string = String) {}

  set(value: number): void {
    if (value === this.last) return;
    this.last = value;
    this.node.data = this.format(value);
  }

  /** After a change of units, the same number reads differently. */
  forget(): void {
    this.last = Number.NaN;
  }
}

/**
 * Large numerals: every digit in a cell of its own, so that the number does not jitter while the digits keep
 * the footless 1 of Space Grotesk. Tabular figures would swap it for one with a slab.
 */
export class Digits {
  readonly el = h('span', { class: 'digits' });
  private readonly cells: { node: Text; char: string; mark: Flag; off: Flag }[] = [];
  private last = Number.NaN;

  constructor(
    cells: number,
    private readonly format: (value: number) => string = String,
  ) {
    for (let i = 0; i < cells; i++) {
      const node = document.createTextNode('');
      const el = h('span', {}, node);
      this.el.append(el);
      this.cells.push({ node, char: '', mark: new Flag(el, 'data-mark'), off: new Flag(el, 'hidden') });
    }
  }

  set(value: number): void {
    if (value === this.last) return;
    this.last = value;
    const text = this.format(value);
    this.cells.forEach((cell, i) => {
      const char = text[i] ?? '';
      cell.off.set(char === '');
      if (char === cell.char) return;
      cell.char = cell.node.data = char;
      cell.mark.set(char < '0' || char > '9');
    });
  }

  forget(): void {
    this.last = Number.NaN;
  }
}

/** An attribute that is there or not, written only when it changes. */
export class Flag {
  private last: boolean | null = null;

  constructor(
    private readonly el: Element,
    private readonly name: string,
  ) {}

  set(on: boolean): void {
    if (on === this.last) return;
    this.last = on;
    this.el.toggleAttribute(this.name, on);
  }
}

/** The bank of ticks from the car's tail light: `n` ticks, of which a share is lit. */
export class Ticks {
  readonly el: HTMLElement;
  private last = -1;

  constructor(private readonly n: number) {
    this.el = h('div', { class: 'ticks', style: `--n:${n};--lit:0` });
  }

  /** 0..1. Anything above zero lights at least one tick. */
  set(share: number): void {
    const lit = share <= 0 ? 0 : Math.max(1, Math.round(Math.min(1, share) * this.n));
    if (lit === this.last) return;
    this.last = lit;
    this.el.style.setProperty('--lit', String(lit));
  }
}
