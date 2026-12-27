/**
 * How one playable car looks: plain JSON, so it goes straight into a save file.
 * Vehicles draws it (VehiclesModule.applyConfig); Gameplay edits, prices and stores it.
 */

export const VEHICLE_CONFIG_VERSION = 1;

/** '#rrggbb', lower case: what <input type="color"> gives. */
export type HexColor = `#${string}`;

export const VEHICLE_MODELS = ['h7', 'hatch', 'muscle', 'rally', 'gt', 'hyper'] as const;
export type VehicleModelId = (typeof VEHICLE_MODELS)[number];

/** Paint zones. `primary` is the body, `secondary` the replacement and contrast panels, `accent` the stripes, `trim` the dark parts. */
export const PAINT_ZONES = ['primary', 'secondary', 'accent', 'trim'] as const;
export type PaintZone = (typeof PAINT_ZONES)[number];

export const PAINT_FINISHES = ['satin', 'gloss', 'metallic', 'pearl', 'matte'] as const;
export type PaintFinish = (typeof PAINT_FINISHES)[number];

export interface Paint {
  color: HexColor;
  finish: PaintFinish;
}

/** Option ids per socket. The first is the default. Labels are for the garage UI. */
export const PART_CATALOG = {
  frontBumper: [
    { id: 'stock', label: 'Stock nose' },
    { id: 'splitter', label: 'Track splitter' },
    { id: 'ram', label: 'Ram bar' },
  ],
  hood: [
    { id: 'stock', label: 'Stock hood' },
    { id: 'vented', label: 'Vented hood' },
    { id: 'scoop', label: 'Intake scoop' },
  ],
  sideSkirts: [
    { id: 'stock', label: 'Stock sills' },
    { id: 'blade', label: 'Blade skirts' },
    { id: 'armored', label: 'Armoured skirts' },
  ],
  spoiler: [
    { id: 'stock', label: 'Low blade' },
    { id: 'gt', label: 'GT wing' },
    { id: 'none', label: 'No spoiler' },
  ],
  rearBumper: [
    { id: 'stock', label: 'Stock diffuser' },
    { id: 'race', label: 'Race tunnel' },
    { id: 'street', label: 'Street bumper' },
  ],
  rims: [
    { id: 'stock', label: 'Stock alloys' },
    { id: 'mesh', label: 'Mesh' },
    { id: 'dish', label: 'Deep dish' },
  ],
  tyres: [
    { id: 'stock', label: 'Sport' },
    { id: 'slick', label: 'Semi-slick' },
    { id: 'rally', label: 'Rally' },
  ],
} as const;

export type PartSlot = keyof typeof PART_CATALOG;
export type PartId<S extends PartSlot> = (typeof PART_CATALOG)[S][number]['id'];
export type PartSelection = { [S in PartSlot]: PartId<S> };
export const PART_SLOTS = Object.keys(PART_CATALOG) as PartSlot[];

export const LIVERIES = ['works', 'stripes', 'splinter', 'none', 'band'] as const;
export type LiveryId = (typeof LIVERIES)[number];

export interface VehicleConfig {
  version: typeof VEHICLE_CONFIG_VERSION;
  model: VehicleModelId;
  paint: Record<PaintZone, Paint>;
  glass: HexColor;
  /** Tail lamps and light bar. */
  lights: HexColor;
  /** Underglow. Black is off. */
  glow: HexColor;
  /** 0 pristine .. 1 battered. Cosmetic; crash damage is PlayerState.damage. */
  wear: number;
  livery: LiveryId;
  /** Up to two digits, or empty for none. */
  number: string;
  parts: PartSelection;
}

type Look = Pick<VehicleConfig, 'wear' | 'livery' | 'number'> & { readonly paint: Partial<Record<PaintZone, Paint>> };

/** How each car leaves the factory, where it differs from plain off-white. */
const FACTORY: Record<VehicleModelId, Look> = {
  h7: { paint: {}, wear: 0.12, livery: 'band', number: '31' },
  hatch: { paint: { primary: { color: '#e0641a', finish: 'gloss' }, secondary: { color: '#e9e6de', finish: 'matte' }, accent: { color: '#121416', finish: 'matte' } }, wear: 0.3, livery: 'works', number: '83' },
  muscle: { paint: { primary: { color: '#6d111a', finish: 'metallic' }, secondary: { color: '#111315', finish: 'satin' }, accent: { color: '#e8e4da', finish: 'gloss' } }, wear: 0, livery: 'stripes', number: '71' },
  rally: { paint: { primary: { color: '#1d4fa8', finish: 'pearl' }, secondary: { color: '#e9ecef', finish: 'gloss' }, accent: { color: '#ff7a1a', finish: 'gloss' } }, wear: 0.25, livery: 'splinter', number: '24' },
  gt: { paint: { primary: { color: '#2c6650', finish: 'metallic' }, secondary: { color: '#1a1d1f', finish: 'gloss' }, accent: { color: '#b9a77a', finish: 'satin' } }, wear: 0, livery: 'none', number: '' },
  hyper: { paint: { primary: { color: '#23262b', finish: 'metallic' }, secondary: { color: '#0d0f11', finish: 'gloss' }, accent: { color: '#ff5a1f', finish: 'gloss' } }, wear: 0, livery: 'none', number: '' },
};

/** Paint for rivals in the rally hatch. */
export const RALLY_RIVALS: readonly HexColor[] = ['#1f56b5', '#e4e6e8', '#1c6b45'];

/** The car as it is sold, in factory paint. A fresh copy each time. */
export function defaultVehicleConfig(model: VehicleModelId = 'h7'): VehicleConfig {
  const { paint, ...look } = FACTORY[model];
  const zone = (name: PaintZone, fallback: Paint): Paint => ({ ...(paint[name] ?? fallback) });
  return {
    version: VEHICLE_CONFIG_VERSION,
    model,
    paint: {
      primary: zone('primary', { color: '#e9e5d8', finish: 'gloss' }),
      secondary: zone('secondary', { color: '#e9e5d8', finish: 'gloss' }),
      accent: zone('accent', { color: '#17402f', finish: 'gloss' }),
      trim: zone('trim', { color: '#14171a', finish: 'satin' }),
    },
    glass: '#0c1a1e',
    lights: '#ff2a10',
    glow: '#000000',
    ...look,
    parts: {
      frontBumper: 'stock',
      hood: 'stock',
      sideSkirts: 'stock',
      spoiler: 'stock',
      rearBumper: 'stock',
      rims: 'stock',
      tyres: model === 'hatch' || model === 'rally' ? 'rally' : 'stock',
    },
  };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

const hex = (value: unknown, fallback: HexColor): HexColor =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? (value.toLowerCase() as HexColor) : fallback;

/** Turns anything, such as an old or damaged save, into a valid config. Unknown values fall back to the default. */
export function parseVehicleConfig(input: unknown): VehicleConfig {
  const raw = record(input);
  const out = defaultVehicleConfig(oneOf(raw['model'], VEHICLE_MODELS, 'h7'));
  const paint = record(raw['paint']);
  for (const zone of PAINT_ZONES) {
    const from = record(paint[zone]);
    out.paint[zone] = {
      color: hex(from['color'], out.paint[zone].color),
      finish: oneOf(from['finish'], PAINT_FINISHES, out.paint[zone].finish),
    };
  }
  out.glass = hex(raw['glass'], out.glass);
  out.lights = hex(raw['lights'], out.lights);
  out.glow = hex(raw['glow'], out.glow);
  const wear = raw['wear'];
  if (typeof wear === 'number' && Number.isFinite(wear)) out.wear = Math.min(1, Math.max(0, wear));
  out.livery = oneOf(raw['livery'], LIVERIES, out.livery);
  const number = raw['number'];
  if (typeof number === 'string' && /^\d{0,2}$/.test(number)) out.number = number;
  const parts = record(raw['parts']);
  for (const slot of PART_SLOTS) {
    const ids = PART_CATALOG[slot].map((p) => p.id) as string[];
    if (ids.includes(parts[slot] as string)) (out.parts as Record<PartSlot, string>)[slot] = parts[slot] as string;
  }
  return out;
}

/** Factory look of the sports coupe until save version 6. */
const FORMER = { primary: '#e6ad0c', secondary: '#98a5ad', accent: '#101214', trim: '#14171a', number: '07' };

/** For old saves: a sports coupe still in its former factory paint gets today's. Paint, lettering or a number of the player's own stay. */
export function renewFactoryLook(config: VehicleConfig): VehicleConfig {
  const untouched = config.model === 'h7' && config.livery === 'works' && PAINT_ZONES.every((zone) => config.paint[zone].color === FORMER[zone]);
  if (!untouched) return config;
  const { paint, livery, wear, number } = defaultVehicleConfig('h7');
  return { ...config, paint, livery, wear, number: config.number === FORMER.number ? number : config.number };
}
