import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Navigator } from '../../src/ui/navigation';
import { titleScreen, type MenuHost } from '../../src/ui/screens';

/** Just enough of an element for the menus: a tree, attributes, the focus and a place on the page. */
class Fake extends EventTarget {
  readonly children: Fake[] = [];
  private readonly attributes = new Map<string, string>();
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
    this.children.push(...children.filter((c) => c instanceof Fake));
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
  querySelectorAll(selector: string) {
    return this.all.filter((el) => el.matches(selector));
  }
  getBoundingClientRect() {
    const { left, top, width, height } = this.rect;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }
  focus() {
    (document as unknown as { activeElement: Fake }).activeElement = this;
  }
  click() {
    this.dispatchEvent(new Event('click', { cancelable: true }));
  }
  scrollIntoView() {}
}

const buttons = Array.from({ length: 17 }, () => ({ value: 0 }));
const axes = [0, 0, 0, 0];
let keys: EventTarget;

beforeEach(() => {
  keys = new EventTarget();
  vi.stubGlobal('window', keys);
  vi.stubGlobal('document', { activeElement: null, createElement: (tag: string) => new Fake(tag), createTextNode: () => ({}) });
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('navigator', { getGamepads: () => [{ connected: true, mapping: 'standard', buttons, axes }] });
});
afterEach(() => void vi.unstubAllGlobals());

/** The title screen with the list at the lower left and the link in the lower right corner, as the style sheet puts them. */
function title(warning: Fake | null = null) {
  const host = { view: { modes: [] }, has: () => true, preferences: {} } as unknown as MenuHost;
  const line = warning && { el: warning as unknown as HTMLElement, refresh() {} };
  const el = titleScreen(host, () => null, () => null, () => {}, line).el as unknown as Fake;
  const items = el.all.filter((e) => e.tag === 'button' && !e.hidden && e !== warning);
  // A line with a note under it is wider than the others, and so nearer to the corner.
  items.forEach((item, i) => (item.rect = { left: 80, top: 500 + i * 70, width: i === 1 ? 600 : 300, height: 60 }));
  const link = el.all.find((e) => e.getAttribute('href') === 'licences.txt')!;
  link.rect = { left: 1650, top: 1040, width: 200, height: 20 };
  const pages = new Navigator({ scope: () => el as unknown as HTMLElement, back() {}, tab() {}, pause: () => false, pausePad: () => false, capture: () => false }, () => {});
  items[0]!.focus();
  return { pages, items, link, active: () => document.activeElement as unknown as Fake };
}

const key = (code: string) => keys.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false }));

describe('The credits link on the title screen', () => {
  it('is the next stop below the menu with the arrow keys, and Up leads back', () => {
    const { items, link, active } = title();
    for (let i = 1; i < items.length; i++) key('ArrowDown');
    expect(active()).toBe(items.at(-1));
    key('ArrowDown');
    expect(active()).toBe(link);
    key('ArrowUp');
    expect(active()).toBe(items.at(-1));
    key('ArrowDown');
    key('ArrowDown');
    expect(active()).toBe(items[0]);
    // Lists wrap around, so Up from the first line reaches it as well.
    key('ArrowUp');
    expect(active()).toBe(link);
  });

  it('is reached and opened with a gamepad', () => {
    const { pages, items, link, active } = title();
    let time = 0;
    const tap = (button: number) => {
      buttons[button]!.value = 1;
      pages.poll((time += 1000));
      buttons[button]!.value = 0;
      pages.poll((time += 16));
    };
    for (let i = 0; i < items.length; i++) tap(13);
    expect(active()).toBe(link);
    let opened = 0;
    link.addEventListener('click', () => opened++);
    tap(0);
    expect(opened).toBe(1);
    tap(12);
    expect(active()).toBe(items.at(-1));
    axes[1] = 1;
    pages.poll((time += 1000));
    axes[1] = 0;
    expect(active()).toBe(link);
  });

  it('asks for Enter or a click when a gamepad press cannot open it', () => {
    const activation = { isActive: false };
    Object.assign(navigator, { userActivation: activation });
    const { pages, items, link, active } = title();
    let time = 0;
    const tap = (button: number) => {
      buttons[button]!.value = 1;
      pages.poll((time += 1000));
      buttons[button]!.value = 0;
      pages.poll((time += 16));
    };
    let followed: boolean | null = null;
    link.addEventListener('click', (e) => (followed = !e.defaultPrevented));
    for (let i = 0; i < items.length; i++) tap(13);
    expect(active()).toBe(link);
    tap(0);
    expect(followed).toBe(false);
    expect(link.textContent).toBe('Press Enter or click to open the credits');
    // Enter and the mouse are gestures: the browser follows the link by itself.
    activation.isActive = true;
    link.click();
    expect(followed).toBe(true);
    expect(link.textContent).toBe('Credits and licences');
    activation.isActive = false;
    link.click();
    link.dispatchEvent(new Event('blur'));
    expect(link.textContent).toBe('Credits and licences');
  });

  it('does not stand between the warning in the top corner and the menu', () => {
    const warning = new Fake('button');
    warning.rect = { left: 1420, top: 100, width: 430, height: 150 };
    const { items, link, active } = title(warning);
    key('ArrowUp');
    expect(active()).toBe(warning);
    key('ArrowDown');
    expect(items).toContain(active());
    items.at(-1)!.focus();
    key('ArrowDown');
    expect(active()).toBe(link);
    key('ArrowUp');
    expect(active()).toBe(items.at(-1));
  });
});
