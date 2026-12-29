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

describe('The pages for body, lights and interior', () => {
  beforeEach(() => vi.stubGlobal('document', { activeElement: null, createElement: (tag: string) => new Fake(tag) }));
  afterEach(() => void vi.unstubAllGlobals());

  function garage(model: VehicleConfig['model'] = 'rally') {
    const applied: VehicleConfig[] = [];
    const saved: VehicleConfig[] = [];
    const camera: string[] = [];
    const config = defaultVehicleConfig(model);
    const parts = [{ slot: 'spoiler', id: 'none', price: 900 }, { slot: 'spoiler', id: 'lip', price: 900 }, { slot: 'ride', id: 'low', price: 900 }, { slot: 'ride', id: 'lowest', price: null }, { slot: 'rearBumper', id: 'race', price: 900 }];
    const host = {
      view: { garage: { config, credits: 50_000, upgrades: [], parts, cars: [] } },
      actions: { saveConfig: (c: VehicleConfig) => saved.push(c), buyPart: vi.fn(() => true) },
      preferences: { units: 'metric' },
      selectKey: 'Enter',
      refreshHints() {},
    } as unknown as MenuHost;
    const vehicles = {
      applyConfig: (c: VehicleConfig) => applied.push(structuredClone(c)),
      garage: { enter() {}, exit() {}, orbit: () => camera.push('orbit'), sit: () => camera.push('sit') },
    };
    vi.stubGlobal('window', { innerWidth: 1600, innerHeight: 900, setTimeout, clearTimeout });
    const screen = garageScreen(host, vehicles as never, { setViewOffset() {} } as never, SHIPPED, () => true);
    screen.open();
    const el = screen.el as unknown as Fake;
    const find = (test: (node: Fake) => boolean) => el.all.find(test)!;
    const tab = (name: string) => find((node) => node.getAttribute('role') === 'tab' && node.text === name).click();
    const line = (name: string) => find((node) => node.getAttribute('aria-label')?.startsWith(name) === true);
    /** The swatches of one row, by their names. */
    const swatch = (row: string, name: string) => line(row).all.find((node) => node.getAttribute('aria-label') === name)!;
    const step = (name: string, by: number) => line(name).dispatchEvent(new CustomEvent('adjust', { detail: by }));
    const frame = () => screen.update!(0, 0.016, { x: 0, y: 0 });
    return { applied, saved, camera, find, tab, line, swatch, step, frame };
  }

  it('offers each spoiler or none, and four ride heights', () => {
    const { applied, saved, tab, line, step } = garage();
    tab('Body');
    const spoilers = [1, 2, 3, 4, 5].map(() => {
      step('Spoiler:', 1);
      return applied.at(-1)!.parts.spoiler;
    });
    expect(spoilers).toEqual(['lip', 'ducktail', 'wing', 'gt', 'none']);
    // Not paid for: looked at, not kept.
    expect(saved.at(-1)!.parts.spoiler).toBe('stock');
    step('Spoiler:', 1);
    expect(line('Spoiler:').getAttribute('aria-label')).toBe('Spoiler: Factory');
    const seen = [1, 2, 3, 4].map(() => {
      step('Ride height', 1);
      return applied.at(-1)!.parts.ride;
    });
    expect(seen).toEqual(['low', 'lowest', 'high', 'stock']);
  });

  it.each([['h7', 5], ['muscle', 5], ['gt', 5], ['hyper', 3]] as const)('keeps a spoiler on the %s', (model, count) => {
    const { applied, tab, step } = garage(model);
    tab('Body');
    const seen = new Set(Array.from({ length: count }, () => {
      step('Spoiler:', 1);
      return applied.at(-1)!.parts.spoiler;
    }));
    expect(seen.size).toBe(count);
    expect(seen.has('none')).toBe(false);
  });

  it('offers the body kit that suits the car, with one finish for all of it', () => {
    const { applied, saved, tab, line, step } = garage('rally');
    tab('Body');
    const finish = () => line('Body kit finish') as unknown as { hidden: boolean };
    expect(finish().hidden).toBe(true);
    const seen = (name: string, slot: 'frontBumper' | 'sideSkirts' | 'rearBumper', count: number) => Array.from({ length: count }, () => {
      step(name, 1);
      return applied.at(-1)!.parts[slot];
    });
    expect(seen('Front add-on:', 'frontBumper', 3)).toEqual(['lip', 'splitter', 'stock']);
    expect(seen('Side skirts:', 'sideSkirts', 3)).toEqual(['blade', 'deep', 'stock']);
    expect(seen('Rear diffuser:', 'rearBumper', 1)).toEqual(['race']);
    expect(finish().hidden).toBe(false);
    step('Body kit finish', 1);
    // The finish is free; the part that is only looked at is not kept.
    expect(saved.at(-1)!).toMatchObject({ kitFinish: 'carbon', parts: { rearBumper: 'stock' } });
  });

  it('has no line for what a car cannot take', () => {
    const { tab, line, find } = garage('h7');
    tab('Body');
    expect(line('Front add-on:')).toBeDefined();
    expect(line('Side skirts:')).toBeDefined();
    expect(find((node) => node.getAttribute('aria-label')?.startsWith('Rear diffuser') === true)).toBeUndefined();
  });

  it('offers a finish for the spoilers built in code, and for no other', () => {
    const { saved, tab, line, step } = garage('h7');
    tab('Body');
    const finish = () => line('Spoiler finish') as unknown as { hidden: boolean };
    expect(finish().hidden).toBe(true);
    step('Spoiler:', 1);
    expect(finish().hidden).toBe(false);
    step('Spoiler finish', -1);
    // The finish is free: it is kept while the spoiler is only looked at.
    expect(saved.at(-1)!).toMatchObject({ spoilerFinish: 'carbon', parts: { spoiler: 'stock' } });
    step('Spoiler:', -1);
    expect(finish().hidden).toBe(true);
  });

  it('keeps chosen colours, and the factory’s swatch brings the factory’s back', () => {
    const { saved, tab, swatch } = garage();
    tab('Paint');
    swatch('Window tint', 'Blue').click();
    tab('Lights');
    swatch('Headlamps', 'Yellow').click();
    swatch('Underglow', 'Cyan').click();
    tab('Interior');
    swatch('Leather', 'Tan').click();
    const factory = defaultVehicleConfig('rally');
    expect(saved.at(-1)).toMatchObject({ glass: '#2a62c0', head: '#ffc21a', glow: '#14c8ff', interior: { ...factory.interior, leather: '#b98a54' } });
    swatch('Leather', 'Factory').click();
    tab('Lights');
    swatch('Headlamps', 'Factory').click();
    swatch('Underglow', 'Off').click();
    tab('Paint');
    swatch('Window tint', 'Factory').click();
    expect(saved.at(-1)).toEqual(factory);
  });

  it('sits the camera in the driver’s seat for the interior only', () => {
    const { camera, tab, frame } = garage();
    tab('Interior');
    frame();
    tab('Lights');
    frame();
    expect(camera).toEqual(['sit', 'orbit']);
  });
});
