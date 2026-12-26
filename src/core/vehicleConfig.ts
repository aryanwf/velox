/**
 * How one playable car looks: plain JSON, so it goes straight into a save file.
 * Vehicles draws it (VehiclesModule.applyConfig); Gameplay edits, prices and stores it.
 */

export const VEHICLE_CONFIG_VERSION = 1;

/** '#rrggbb', lower case: what <input type="color"> gives. */
export type HexColor = `#${string}`;

export const VEHICLE_MODELS = ['h7', 'sprinter', 'muscle', 'cruiser'] as const;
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

/** Option ids per socket. The first is the reel's part and the default. Labels are for the garage UI. */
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
  diffuser: [
    { id: 'stock', label: 'Finned diffuser' },
    { id: 'race', label: 'Race tunnel' },
    { id: 'guard', label: 'Skid guard' },
  ],
  thrusters: [
    { id: 'stock', label: 'Twin turbine' },
    { id: 'vector', label: 'Vectoring petals' },
    { id: 'quad', label: 'Quad jets' },
  ],
  pods: [
    { id: 'stock', label: 'Finned drums' },
    { id: 'ring', label: 'Open rings' },
    { id: 'shrouded', label: 'Shrouded discs' },
  ],
} as const;

export type PartSlot = keyof typeof PART_CATALOG;
export type PartId<S extends PartSlot> = (typeof PART_CATALOG)[S][number]['id'];
export type PartSelection = { [S in PartSlot]: PartId<S> };
export const PART_SLOTS = Object.keys(PART_CATALOG) as PartSlot[];

export const LIVERIES = ['works', 'stripes', 'splinter', 'none'] as const;
export type LiveryId = (typeof LIVERIES)[number];

export interface VehicleConfig {
  version: typeof VEHICLE_CONFIG_VERSION;
  model: VehicleModelId;
  paint: Record<PaintZone, Paint>;
  glass: HexColor;
  /** Tail lamps and light bar. */
  lights: HexColor;
  /** Thrusters, pods and underglow. */
  glow: HexColor;
  /** 0 pristine .. 1 battered. Cosmetic; crash damage is PlayerState.damage. */
  wear: number;
  livery: LiveryId;
  /** Up to two digits, or empty for none. */
  number: string;
  parts: PartSelection;
}

/** The reel's weathered yellow #07. A fresh copy each time, so callers may edit it. */
export function defaultVehicleConfig(model: VehicleModelId = 'h7'): VehicleConfig {
  return {
    version: VEHICLE_CONFIG_VERSION,
    model,
    paint: {
      primary: { color: '#e6ad0c', finish: 'satin' },
      secondary: { color: '#b9c3ca', finish: 'matte' },
      accent: { color: '#101214', finish: 'satin' },
      trim: { color: '#14171a', finish: 'satin' },
    },
    glass: '#0c1a1e',
    lights: '#ff2a10',
    glow: '#6fe4ff',
    wear: 0.6,
    livery: 'works',
    number: '07',
    parts: {
      frontBumper: 'stock',
      hood: 'stock',
      sideSkirts: 'stock',
      spoiler: 'stock',
      diffuser: 'stock',
      thrusters: 'stock',
      pods: 'stock',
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
