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
    { id: 'stock', label: 'Factory' },
    { id: 'lip', label: 'Front lip' },
    { id: 'splitter', label: 'Splitter' },
    { id: 'ram', label: 'Ram bar' },
  ],
  hood: [
    { id: 'stock', label: 'Stock hood' },
    { id: 'vented', label: 'Vented hood' },
    { id: 'scoop', label: 'Intake scoop' },
  ],
  sideSkirts: [
    { id: 'stock', label: 'Factory' },
    { id: 'blade', label: 'Side blades' },
    { id: 'deep', label: 'Deep skirts' },
    { id: 'armored', label: 'Armoured skirts' },
  ],
  spoiler: [
    { id: 'stock', label: 'Factory' },
    { id: 'lip', label: 'Low lip' },
    { id: 'ducktail', label: 'Ducktail' },
    { id: 'wing', label: 'Street wing' },
    { id: 'gt', label: 'Racing wing' },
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
    // The designs that cars are sold with (FACTORY_RIMS), for the other cars.
    { id: 'paired', label: 'Twin five' },
    { id: 'classic', label: 'Broad five' },
    { id: 'fine', label: 'Slim ten' },
    { id: 'star', label: 'Forked seven' },
  ],
  tyres: [
    { id: 'stock', label: 'Sport' },
    { id: 'slick', label: 'Semi-slick' },
    { id: 'rally', label: 'Rally' },
  ],
  /** 'large' is a larger rim under a lower tyre; the wheel as a whole stays as it is. */
  rimSize: [
    { id: 'stock', label: 'Factory' },
    { id: 'large', label: 'Larger' },
  ],
  /** How high the body sits over its wheels. Looks only: see RIDE_DROP. */
  ride: [
    { id: 'stock', label: 'Factory' },
    { id: 'low', label: 'Lowered' },
    { id: 'lowest', label: 'Slammed' },
    { id: 'high', label: 'Raised' },
  ],
} as const;

export type PartSlot = keyof typeof PART_CATALOG;
export type PartId<S extends PartSlot> = (typeof PART_CATALOG)[S][number]['id'];
export type PartSelection = { [S in PartSlot]: PartId<S> };
export const PART_SLOTS = Object.keys(PART_CATALOG) as PartSlot[];
/** The slots of a wheel. The others are body parts. */
export const WHEEL_SLOTS = ['rims', 'rimSize', 'tyres'] as const;

export type RimDesign = PartId<'rims'>;

/** The design of each car's 'stock' rims, as rims() in tools/blender/road.py makes it. Under this id it is 'stock' again. */
export const FACTORY_RIMS: Readonly<Record<VehicleModelId, RimDesign>> = { h7: 'paired', hatch: 'paired', muscle: 'classic', rally: 'paired', gt: 'fine', hyper: 'star' };
/** The rims one car can have, its own first. */
export const rimsFor = (model: VehicleModelId) => PART_CATALOG.rims.filter(({ id }) => id !== FACTORY_RIMS[model]);
/** Their tail looks broken without the spoiler: a dark patch, or on the hypercar a ragged seam. So it stays on. */
const KEEPS_SPOILER: readonly VehicleModelId[] = ['h7', 'muscle', 'gt', 'hyper'];
/** Spoilers built in code that do not suit a car: the hypercar's engine cover has a spine that only a wing closes. */
const SPOILERS_LEFT_OUT: Partial<Record<VehicleModelId, readonly string[]>> = { hyper: ['lip', 'ducktail'] };
/** The spoilers one car can have. */
export const spoilersFor = (model: VehicleModelId) =>
  PART_CATALOG.spoiler.filter(({ id }) => (id === 'none' ? !KEEPS_SPOILER.includes(model) : !SPOILERS_LEFT_OUT[model]?.includes(id)));
/** The spoilers that are built in code, not taken from the car's model. */
export const SPOILER_DESIGNS = ['lip', 'ducktail', 'wing', 'gt'] as const;
export type SpoilerDesign = (typeof SPOILER_DESIGNS)[number];
export const spoilerDesign = ({ parts }: VehicleConfig): SpoilerDesign | null => SPOILER_DESIGNS.find((id) => id === parts.spoiler) ?? null;
/** What such a spoiler is finished in. The stands of the wings stay black. */
export const SPOILER_FINISHES = ['body', 'black', 'carbon'] as const;
export type SpoilerFinish = (typeof SPOILER_FINISHES)[number];

/** The slots that take a part built in code, added below the factory's bumpers and sills, which stay. */
export const KIT_SLOTS = ['frontBumper', 'sideSkirts'] as const;
export type KitSlot = (typeof KIT_SLOTS)[number];
export const KIT_DESIGNS = ['lip', 'splitter', 'blade', 'deep'] as const;
export type KitDesign = (typeof KIT_DESIGNS)[number];
/**
 * Designs that do not suit a car. A factory splitter leaves no room under the nose; the guard plates and hooks of the
 * hatch and the rally car need a deep lip over them and stand in a blade's way; and the muscle coupe's own black chin
 * hides a lip.
 */
const KIT_LEFT_OUT: Readonly<Record<VehicleModelId, readonly KitDesign[]>> = {
  h7: ['lip', 'splitter'],
  hatch: ['splitter'],
  muscle: ['lip'],
  rally: ['splitter'],
  gt: ['lip', 'splitter'],
  hyper: ['lip', 'splitter'],
};
/** What one car can have in one of these slots, the factory's first. */
export const kitFor = (model: VehicleModelId, slot: KitSlot) =>
  PART_CATALOG[slot].filter(({ id }) => id === 'stock' || (KIT_DESIGNS as readonly string[]).includes(id) && !KIT_LEFT_OUT[model].includes(id as KitDesign));
export const kitDesign = ({ parts }: VehicleConfig, slot: KitSlot): KitDesign | null => KIT_DESIGNS.find((id) => id === parts[slot]) ?? null;

/** What rims and brake calipers are painted when nothing is chosen. */
export const FACTORY_WHEEL_COLORS: { readonly rim: HexColor; readonly caliper: HexColor } = { rim: '#74787d', caliper: '#c01a10' };

/** Colours of the rims and the brake calipers. Null is what the car is sold with. */
export interface WheelPaint {
  rim: Paint | null;
  caliper: HexColor | null;
}

/** Metres by which the body is drawn lower than as sold, + down. The physics knows nothing of it. */
export const RIDE_DROP: Readonly<Record<PartId<'ride'>, number>> = { stock: 0, low: 0.025, lowest: 0.045, high: -0.03 };

/** The cabin: dashboard and panels, leather (seats, wheel rim, top of the dash), seat belts and door pulls. */
export const INTERIOR_ZONES = ['dash', 'leather', 'belt'] as const;
export type InteriorZone = (typeof INTERIOR_ZONES)[number];
export const FACTORY_INTERIOR: Readonly<Record<InteriorZone, HexColor>> = { dash: '#1c1a18', leather: '#17161a', belt: '#a01414' };

export const LIVERIES = ['works', 'stripes', 'splinter', 'none', 'band'] as const;
export type LiveryId = (typeof LIVERIES)[number];

export interface VehicleConfig {
  version: typeof VEHICLE_CONFIG_VERSION;
  model: VehicleModelId;
  paint: Record<PaintZone, Paint>;
  /** Window tint. */
  glass: HexColor;
  /** Headlamps and the light they throw. */
  head: HexColor;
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
  spoilerFinish: SpoilerFinish;
  /** Of the splitter or lip and the skirts. */
  kitFinish: SpoilerFinish;
  wheelPaint: WheelPaint;
  interior: Record<InteriorZone, HexColor>;
}

/** Glass and headlamps as sold. */
export const FACTORY_GLASS: HexColor = '#0c1a1e';
export const FACTORY_HEAD: HexColor = '#e6f1ff';

type Look = Pick<VehicleConfig, 'wear' | 'livery' | 'number'> & { readonly paint: Partial<Record<PaintZone, Paint>> };

/** How each car leaves the factory, where it differs from plain off-white. */
const FACTORY: Record<VehicleModelId, Look> = {
  h7: { paint: {}, wear: 0.12, livery: 'band', number: '31' },
  hatch: { paint: { primary: { color: '#17808a', finish: 'gloss' }, secondary: { color: '#1c2024', finish: 'matte' }, accent: { color: '#121416', finish: 'matte' } }, wear: 0.3, livery: 'works', number: '83' },
  muscle: { paint: { primary: { color: '#6d111a', finish: 'metallic' }, secondary: { color: '#111315', finish: 'satin' }, accent: { color: '#e8e4da', finish: 'gloss' } }, wear: 0, livery: 'band', number: '71' },
  rally: { paint: { primary: { color: '#1d4fa8', finish: 'pearl' }, secondary: { color: '#e9ecef', finish: 'gloss' }, accent: { color: '#ff7a1a', finish: 'gloss' } }, wear: 0.25, livery: 'splinter', number: '24' },
  gt: { paint: { primary: { color: '#2c6650', finish: 'metallic' }, secondary: { color: '#1a1d1f', finish: 'gloss' }, accent: { color: '#b9a77a', finish: 'satin' } }, wear: 0, livery: 'none', number: '' },
  hyper: { paint: { primary: { color: '#aebac3', finish: 'metallic' }, secondary: { color: '#0d0f11', finish: 'gloss' }, accent: { color: '#ff5a1f', finish: 'gloss' } }, wear: 0, livery: 'none', number: '' },
};

/** Paint for rivals in the rally hatch. */
export const RALLY_RIVALS: readonly HexColor[] = ['#8c2f63', '#c98a1e', '#4a5058'];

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
    glass: FACTORY_GLASS,
    head: FACTORY_HEAD,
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
      rimSize: 'stock',
      ride: 'stock',
    },
    spoilerFinish: 'body',
    kitFinish: 'black',
    wheelPaint: { rim: null, caliper: null },
    interior: { ...FACTORY_INTERIOR },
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
  out.head = hex(raw['head'], out.head);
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
  if (out.parts.rims === FACTORY_RIMS[out.model]) out.parts.rims = 'stock';
  if (!spoilersFor(out.model).some(({ id }) => id === out.parts.spoiler)) out.parts.spoiler = 'stock';
  for (const slot of KIT_SLOTS) if (!kitFor(out.model, slot).some(({ id }) => id === out.parts[slot])) (out.parts as Record<PartSlot, string>)[slot] = 'stock';
  out.spoilerFinish = oneOf(raw['spoilerFinish'], SPOILER_FINISHES, out.spoilerFinish);
  out.kitFinish = oneOf(raw['kitFinish'], SPOILER_FINISHES, out.kitFinish);
  const wheelPaint = record(raw['wheelPaint']);
  const rim = record(wheelPaint['rim']);
  // '#' is no colour: what cannot be read stays as sold.
  const color = hex(rim['color'], '#');
  if (color !== '#') out.wheelPaint.rim = { color, finish: oneOf(rim['finish'], PAINT_FINISHES, 'metallic') };
  const caliper = hex(wheelPaint['caliper'], '#');
  if (caliper !== '#') out.wheelPaint.caliper = caliper;
  const interior = record(raw['interior']);
  for (const zone of INTERIOR_ZONES) out.interior[zone] = hex(interior[zone], out.interior[zone]);
  return out;
}

/** Factory looks until save version 6: colours and finishes in the order of PAINT_ZONES. */
const FORMER: Partial<Record<VehicleModelId, { readonly colors: readonly HexColor[]; readonly finishes: readonly PaintFinish[]; readonly livery: LiveryId; readonly number: string }>> = {
  h7: { colors: ['#e6ad0c', '#98a5ad', '#101214', '#14171a'], finishes: ['satin', 'matte', 'satin', 'satin'], livery: 'works', number: '07' },
  hatch: { colors: ['#e0641a', '#e9e6de', '#121416', '#14171a'], finishes: ['gloss', 'matte', 'matte', 'satin'], livery: 'works', number: '83' },
  muscle: { colors: ['#6d111a', '#111315', '#e8e4da', '#14171a'], finishes: ['metallic', 'satin', 'gloss', 'satin'], livery: 'stripes', number: '71' },
};

/** For old saves: a car still in its former factory paint gets today's. Paint, lettering or a number of the player's own stay. */
export function renewFactoryLook(config: VehicleConfig): VehicleConfig {
  const former = FORMER[config.model];
  if (!former || config.livery !== former.livery || PAINT_ZONES.some((zone, i) => config.paint[zone].color !== former.colors[i] || config.paint[zone].finish !== former.finishes[i])) return config;
  const { paint, livery, wear, number } = defaultVehicleConfig(config.model);
  return { ...config, paint, livery, wear, number: config.number === former.number ? number : config.number };
}
