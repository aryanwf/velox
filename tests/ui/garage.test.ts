import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest';
import { SHIPPED } from '../../src/core/ui';
import { defaultVehicleConfig, type VehicleConfig } from '../../src/core/vehicleConfig';
import { rewindsText } from '../../src/ui/format';
import { garageScreen, reach } from '../../src/ui/garage';
import type { MenuHost, Screen } from '../../src/ui/screens';

test('the camera of the garage stands further away the longer the car looks', () => {
  const [side, front] = [reach('muscle', Math.PI / 2, 0.29), reach('muscle', 0, 0.29)];
  expect(side).toBeGreaterThan(front);
  expect(side).toBeGreaterThan(reach('hatch', Math.PI / 2, 0.29));
  // Half the length, seen from the near side of the car.
  expect(side).toBeCloseTo(4.85 / 2 / 0.29 + 1.95 / 2, 3);
});

test('rewinds are counted in words', () => {
  expect([null, 0, 1, 3].map(rewindsText)).toEqual(['Rewind as often as you like', 'No rewinds', '1 rewind', '3 rewinds']);
});

/** Just enough of an element for the garage: a tree, attributes and the focus. */
class Fake extends EventTarget {
  children: (Fake | string)[] = [];
  parent: Fake | null = null;
  private readonly attributes = new Map<string, string>();
  readonly style = { setProperty() {} };
  readonly classList = { add() {} };
  innerHTML = '';
  textContent = '';

  constructor(readonly tag: string) {
    super();
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  toggleAttribute(name: string, on: boolean) {
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
  }
  get hidden() {
    return this.hasAttribute('hidden');
  }
  set hidden(on: boolean) {
    this.toggleAttribute('hidden', on);
  }
  append(...children: (Fake | string)[]) {
    for (const child of children) if (child instanceof Fake) child.parent = this;
    this.children.push(...children);
  }
  replaceChildren(...children: (Fake | string)[]) {
    this.children = [];
    this.append(...children);
  }
  get all(): Fake[] {
    return this.children.flatMap((c) => (c instanceof Fake ? [c, ...c.all] : []));
  }
  get text(): string {
    return this.children.map((c) => (c instanceof Fake ? c.text : c)).join('');
  }
  /** Lists of `tag` and `[name="value"]`, as the tabs ask for their controls. */
  querySelectorAll(selector: string) {
    return this.all.filter((el) => selector.split(', ').some((part) => part === el.tag || (part === '[tabindex="0"]' && el.getAttribute('tabindex') === '0')));
  }
  closest(): Fake | null {
    return this.hidden ? this : (this.parent?.closest() ?? null);
  }
  contains(other: Fake | null): boolean {
    return other !== null && (other === this || this.contains(other.parent));
  }
  focus() {
    (document as unknown as { activeElement: Fake }).activeElement = this;
    this.dispatchEvent(new Event('focus'));
  }
  click() {
    this.dispatchEvent(new Event('click'));
  }
  scrollIntoView() {}
}

describe('A part that is only being looked at in the garage', () => {
  beforeEach(() => vi.stubGlobal('document', { activeElement: null, createElement: (tag: string) => new Fake(tag) }));
  afterEach(() => void vi.unstubAllGlobals());

  function garage() {
    let screen: Screen | null = null;
    const applied: VehicleConfig[] = [];
    const actions = { saveConfig: vi.fn(), buyPart: vi.fn(() => true), buyCar: vi.fn(() => false) };
    const car = { summary: '', strength: '', rating: null, stats: [] };
    const host = {
      view: {
        garage: {
          config: defaultVehicleConfig('h7'),
          credits: 50_000,
          upgrades: [],
          parts: [{ slot: 'rims', id: 'mesh', price: 900 }],
          cars: [{ ...car, model: 'h7', name: 'Own', price: null }, { ...car, model: 'hatch', name: 'Other', price: 4000 }],
        },
      },
      actions,
      preferences: { units: 'metric' },
      selectKey: 'Enter',
      refreshHints: () => screen?.deviceChanged?.(),
    } as unknown as MenuHost;
    const vehicles = { applyConfig: (config: VehicleConfig) => applied.push(structuredClone(config)) };
    screen = garageScreen(host, vehicles as never, {} as never, SHIPPED, () => true);
    screen.open();
    const el = screen.el as unknown as Fake;
    const find = (test: (node: Fake) => boolean) => el.all.find(test)!;
    const tab = (name: string) => find((node) => node.getAttribute('role') === 'tab' && node.text === name).click();
    const line = (name: string) => find((node) => node.getAttribute('aria-label')?.startsWith(name) === true);
    const focus = (node: Fake) => {
      node.focus();
      screen!.deviceChanged!();
    };
    const buy = find((node) => node.getAttribute('class') === 'item buy');
    /** Tries on the next rims after the car's own. */
    const tryMesh = () => {
      tab('Wheels');
      focus(line('Rims:'));
      line('Rims:').dispatchEvent(new CustomEvent('adjust', { detail: 1 }));
    };
    return { actions, buy, line, tab, focus, tryMesh, rims: () => applied.at(-1)!.parts.rims };
  }

  it.each(['Cars', 'Paint', 'Livery'])('comes off and is not on offer on the %s page', (name) => {
    const { buy, tab, line, tryMesh, rims } = garage();
    tryMesh();
    expect([rims(), buy.hidden]).toEqual(['mesh', false]);
    tab(name);
    expect([rims(), buy.hidden]).toEqual(['stock', true]);
    tab('Wheels');
    expect([rims(), buy.hidden]).toEqual(['stock', true]);
    expect(line('Rims:').getAttribute('aria-label')).toMatch(/^Rims: Factory/);
  });

  it('names Enter only on its own line, which buys it', () => {
    const { actions, buy, line, focus, tryMesh } = garage();
    tryMesh();
    const rims = line('Rims:');
    expect(buy.text).toBe('Enter Buy Mesh rims900 cr');
    expect(rims.getAttribute('data-enter')).toBe('Buy');
    for (const other of [line('Rim finish:'), line('Another colour')]) {
      focus(other);
      expect(buy.text).toBe('Buy Mesh rims900 cr');
      expect(other.getAttribute('data-enter')).toBeNull();
    }
    // A controller's A is a click on the line in hand.
    focus(rims);
    expect(buy.text).toBe('Enter Buy Mesh rims900 cr');
    rims.click();
    expect(actions.buyPart).toHaveBeenCalledWith('rims', 'mesh');
  });
});
