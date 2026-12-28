/** Just enough of an element for the menus: a tree, attributes, the focus and a place on the page. */
export class Fake extends EventTarget {
  readonly children: Fake[] = [];
  private readonly attributes = new Map<string, string>();
  private readonly classes = new Set<string>();
  readonly classList = { add: (...names: string[]) => names.forEach((name) => this.classes.add(name)) };
  readonly style = { setProperty() {} };
  readonly dataset = {};
  hidden = false;
  textContent = '';
  offsetParent: object | null = {};
  rect = { left: 0, top: 0, width: 0, height: 0 };

  constructor(readonly tag: string) {
    super();
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    if (name === 'hidden') this.hidden = true;
  }
  toggleAttribute(name: string, on: boolean) {
    if (on) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  append(...children: unknown[]) {
    for (const child of children) {
      if (child instanceof Fake) this.children.push(child);
      else if (typeof child === 'string') this.textContent += child;
    }
  }
  replaceChildren(...children: unknown[]) {
    this.children.length = 0;
    this.textContent = '';
    this.append(...children);
  }
  get firstElementChild(): Fake | null {
    return this.children[0] ?? null;
  }
  get lastElementChild(): Fake | null {
    return this.children.at(-1) ?? null;
  }
  get all(): Fake[] {
    return this.children.flatMap((c) => [c, ...c.all]);
  }
  /** Lists of `tag`, `[name]`, `[name="value"]` and `:not([name])`, as the menus use them. */
  matches(selector: string) {
    return selector.split(',').some((part) => {
      const [, tag = '', rest = ''] = /^\s*([a-z]*)(.*?)\s*$/.exec(part)!;
      if (tag && tag !== this.tag) return false;
      return [...rest.matchAll(/(:not\()?\[([a-z-]+)(?:="([^"]*)")?\]\)?/g)].every(([, not, name, value]) => {
        const has = value === undefined ? this.hasAttribute(name!) : this.getAttribute(name!) === value;
        return not ? !has : has;
      });
    });
  }
  querySelector(selector: string) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector: string) {
    return this.all.filter((el) => el.matches(selector));
  }
  getBoundingClientRect() {
    const { left, top, width, height } = this.rect;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }
  focus() {
    const page = document as unknown as { activeElement: Fake | null };
    const from = page.activeElement;
    if (from === this || this.hasAttribute('disabled')) return;
    page.activeElement = this;
    from?.dispatchEvent(new Event('blur'));
  }
  click() {
    this.dispatchEvent(new Event('click', { cancelable: true }));
  }
  scrollIntoView() {}
}
