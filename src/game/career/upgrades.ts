import type { CompoundId } from '../car/ground';
import type { CarSpec } from '../car/spec';
import type { Build } from './performance';

type Mutable<T> = { -readonly [K in keyof T]: T[K] extends object ? Mutable<T[K]> : T[K] };
type Draft = Mutable<CarSpec>;

interface Kit {
  readonly id: string;
  readonly label: string;
  /** Credits. The first kit of every track is stock and free. */
  readonly price: number;
  readonly compound?: CompoundId;
  fit?(car: Draft): void;
}

export interface UpgradeDef {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly kits: readonly Kit[];
}

const power = (car: Draft, factor: number, revs = 0) => {
  car.engine.torque.forEach((point) => (point[1] *= factor));
  car.engine.redline += revs;
  car.engine.clutch *= factor;
  if (revs > 0) for (const point of car.engine.torque.slice(-3)) point[0] += revs;
};
const lighter = (car: Draft, share: number) => {
  car.mass *= 1 - share;
  car.yawInertia *= 1 - share;
  car.rollInertia *= 1 - share;
  car.pitchInertia *= 1 - share;
};
const grip = (car: Draft, factor: number) => {
  car.tyres.front *= factor;
  car.tyres.rear *= factor;
};

/** What can be fitted. Every kit changes the car's real numbers; the figures in the garage are measured afterwards. */
export const UPGRADES: readonly UpgradeDef[] = [
  {
    id: 'engine', label: 'Engine', summary: 'More torque, and later more revs.',
    kits: [
      { id: 'stock', label: 'Stock', price: 0 },
      { id: 'street', label: 'Street map', price: 5800, fit: (c) => power(c, 1.08) },
      { id: 'sport', label: 'Sport cams', price: 10_500, fit: (c) => power(c, 1.17, 250) },
      { id: 'race', label: 'Race engine', price: 24_000, fit: (c) => power(c, 1.3, 500) },
    ],
  },
  {
    id: 'gearbox', label: 'Gearbox', summary: 'Shorter pauses between the gears.',
    kits: [
      { id: 'stock', label: 'Stock', price: 0 },
      { id: 'sport', label: 'Sport gearbox', price: 5400, fit: (c) => void (c.gears.shift = 0.07) },
      { id: 'race', label: 'Sequential', price: 11_000, fit: (c) => void (c.gears.shift = 0.035) },
    ],
  },
  {
    id: 'differential', label: 'Differential', summary: 'How firmly the driven wheels hold together on the throttle.',
    kits: [
      { id: 'stock', label: 'Stock', price: 0 },
      { id: 'sport', label: 'Adjustable', price: 5600, fit: (c) => void Object.assign(c.drive, { lock: 0.55, coastLock: 0.35, preload: 90 }) },
    ],
  },
  {
    id: 'tyres', label: 'Tyres', summary: 'Rain tyres for a wet city, semi-slicks for a dry one.',
    kits: [
      { id: 'stock', label: 'Sport tyres', price: 0 },
      { id: 'rain', label: 'Rain tyres', price: 5000, compound: 'rain' },
      { id: 'wide', label: 'Wide sport tyres', price: 7000, fit: (c) => grip(c, 1.05) },
      { id: 'slick', label: 'Semi-slicks', price: 9000, compound: 'slick', fit: (c) => grip(c, 1.02) },
    ],
  },
  {
    id: 'brakes', label: 'Brakes', summary: 'Bigger discs stay cool when you brake hard again and again.',
    kits: [
      { id: 'stock', label: 'Stock', price: 0 },
      { id: 'sport', label: 'Sport pads', price: 5000, fit: (c) => void ((c.brakes.torque *= 1.12), (c.brakes.fade = 0.22)) },
      { id: 'race', label: 'Race brakes', price: 9000, fit: (c) => void ((c.brakes.torque *= 1.3), (c.brakes.fade = 0.06)) },
    ],
  },
  {
    id: 'suspension', label: 'Suspension', summary: 'Lower and stiffer: less lean, quicker answers.',
    kits: [
      { id: 'stock', label: 'Stock', price: 0 },
      {
        id: 'sport', label: 'Sport springs', price: 5600,
        fit: (c) => void ((c.massHeight -= 0.02), (c.suspension.frontHz *= 1.12), (c.suspension.rearHz *= 1.12), (c.suspension.frontBar *= 1.2), (c.suspension.rearBar *= 1.2)),
      },
      {
        id: 'race', label: 'Coilovers', price: 10_500,
        fit: (c) => void ((c.massHeight -= 0.04), (c.suspension.frontHz *= 1.25), (c.suspension.rearHz *= 1.25), (c.suspension.frontBar *= 1.4), (c.suspension.rearBar *= 1.4), (c.suspension.damping *= 1.1)),
      },
    ],
  },
  {
    id: 'weight', label: 'Weight', summary: 'Helps everywhere: launching, turning and stopping.',
    kits: [
      { id: 'stock', label: 'Stock', price: 0 },
      { id: 'light', label: 'Stripped interior', price: 5400, fit: (c) => lighter(c, 0.045) },
      { id: 'lighter', label: 'Carbon panels', price: 11_000, fit: (c) => lighter(c, 0.09) },
      { id: 'race', label: 'Race shell', price: 27_000, fit: (c) => lighter(c, 0.15) },
    ],
  },
  {
    id: 'aero', label: 'Aerodynamics', summary: 'Presses the car down in fast bends and costs a little top speed.',
    kits: [
      { id: 'stock', label: 'Stock', price: 0 },
      { id: 'street', label: 'Street wing', price: 6000, fit: (c) => void ((c.aero.frontLift *= 1.6), (c.aero.rearLift *= 1.7), (c.aero.drag *= 1.04)) },
      { id: 'race', label: 'Race aero', price: 12_500, fit: (c) => void ((c.aero.frontLift *= 2.6), (c.aero.rearLift *= 2.8), (c.aero.drag *= 1.1)) },
    ],
  },
];

/** Kit by track; what is missing is stock. */
export type Fitted = Readonly<Record<string, string>>;

const copy = (spec: CarSpec): Draft => structuredClone(spec) as Draft;
const kitOf = (def: UpgradeDef, fitted: Fitted): Kit => def.kits.find((k) => k.id === fitted[def.id]) ?? def.kits[0]!;

export interface TuningDef {
  readonly id: string;
  readonly group: string;
  readonly label: string;
  readonly unit: string;
  readonly step: number;
  /** Range as factors of the stock value, or as absolute values. */
  readonly range: readonly [min: number, max: number];
  readonly absolute?: boolean;
  readonly ends: readonly [low: string, high: string];
  /** Track and kits it needs, and how to say so. */
  readonly needs?: { readonly track: string; readonly kits: readonly string[]; readonly text: string };
  read(car: CarSpec): number;
  write(car: Draft, value: number): void;
}

export const TUNING_GROUPS = [
  { id: 'gearing', label: 'Gearing', help: 'A shorter final drive pulls harder out of corners and runs out of revs sooner.' },
  { id: 'springs', label: 'Springs', help: 'Stiffer springs answer faster but skip over bumps. The stiffer end of the car loses grip first.' },
  { id: 'bars', label: 'Anti-roll bars', help: 'They share out the lean. More at the front makes the car push wide, more at the rear makes the tail lively.' },
  { id: 'brakes', label: 'Brakes', help: 'Bias to the front keeps the car straight under braking. To the rear it turns in better, and can swing around.' },
  { id: 'aero', label: 'Aerodynamics', help: 'More pressure on an axle gives it grip in fast bends.' },
  { id: 'differential', label: 'Differential', help: 'Tighter puts the power down better, and pushes the car straight on when you lift.' },
] as const;

const adjustable = { track: 'suspension', kits: ['race'], text: 'Needs coilovers.' };

export const TUNING_ITEMS: readonly TuningDef[] = [
  { id: 'final', group: 'gearing', label: 'Final drive', unit: '', step: 0.05, range: [0.8, 1.2], ends: ['Longer', 'Shorter'], needs: { track: 'gearbox', kits: ['sport', 'race'], text: 'Needs a sport gearbox.' }, read: (c) => c.gears.final, write: (c, v) => void (c.gears.final = v) },
  { id: 'springFront', group: 'springs', label: 'Front springs', unit: 'Hz', step: 0.05, range: [0.75, 1.35], ends: ['Softer', 'Stiffer'], needs: adjustable, read: (c) => c.suspension.frontHz, write: (c, v) => void (c.suspension.frontHz = v) },
  { id: 'springRear', group: 'springs', label: 'Rear springs', unit: 'Hz', step: 0.05, range: [0.75, 1.35], ends: ['Softer', 'Stiffer'], needs: adjustable, read: (c) => c.suspension.rearHz, write: (c, v) => void (c.suspension.rearHz = v) },
  { id: 'damping', group: 'springs', label: 'Damping', unit: '', step: 0.05, range: [0.5, 1.6], ends: ['Loose', 'Tight'], needs: adjustable, read: (c) => c.suspension.damping, write: (c, v) => void (c.suspension.damping = v) },
  { id: 'barFront', group: 'bars', label: 'Front bar', unit: 'N/mm', step: 1, range: [0, 2.2], ends: ['Softer', 'Stiffer'], needs: { track: 'suspension', kits: ['sport', 'race'], text: 'Needs sport springs or coilovers.' }, read: (c) => c.suspension.frontBar / 1000, write: (c, v) => void (c.suspension.frontBar = v * 1000) },
  { id: 'barRear', group: 'bars', label: 'Rear bar', unit: 'N/mm', step: 1, range: [0, 2.2], ends: ['Softer', 'Stiffer'], needs: { track: 'suspension', kits: ['sport', 'race'], text: 'Needs sport springs or coilovers.' }, read: (c) => c.suspension.rearBar / 1000, write: (c, v) => void (c.suspension.rearBar = v * 1000) },
  { id: 'bias', group: 'brakes', label: 'Balance to the front', unit: '%', step: 1, range: [48, 72], absolute: true, ends: ['Rear', 'Front'], needs: { track: 'brakes', kits: ['sport', 'race'], text: 'Needs better brakes.' }, read: (c) => c.brakes.bias * 100, write: (c, v) => void (c.brakes.bias = v / 100) },
  { id: 'wingFront', group: 'aero', label: 'Front', unit: 'N at 200 km/h', step: 25, range: [0.4, 1.4], ends: ['Less', 'More'], needs: { track: 'aero', kits: ['race'], text: 'Needs race aero.' }, read: (c) => c.aero.frontLift * 3086, write: (c, v) => void (c.aero.frontLift = v / 3086) },
  { id: 'wingRear', group: 'aero', label: 'Rear', unit: 'N at 200 km/h', step: 25, range: [0.4, 1.4], ends: ['Less', 'More'], needs: { track: 'aero', kits: ['street', 'race'], text: 'Needs a wing.' }, read: (c) => c.aero.rearLift * 3086, write: (c, v) => void (c.aero.rearLift = v / 3086) },
  { id: 'lock', group: 'differential', label: 'On the throttle', unit: '%', step: 5, range: [10, 90], absolute: true, ends: ['Open', 'Locked'], needs: { track: 'differential', kits: ['sport'], text: 'Needs the adjustable differential.' }, read: (c) => c.drive.lock * 100, write: (c, v) => void (c.drive.lock = v / 100) },
  { id: 'coast', group: 'differential', label: 'Off the throttle', unit: '%', step: 5, range: [0, 80], absolute: true, ends: ['Open', 'Locked'], needs: { track: 'differential', kits: ['sport'], text: 'Needs the adjustable differential.' }, read: (c) => c.drive.coastLock * 100, write: (c, v) => void (c.drive.coastLock = v / 100) },
];

export type Tuning = Readonly<Record<string, number>>;

/** Why a setting cannot be changed with these kits, or null. */
export const lockOf = ({ needs }: TuningDef, fitted: Fitted): string | null => (!needs || needs.kits.includes(fitted[needs.track] ?? '') ? null : needs.text);

/** Smallest and largest value of a setting on a car, in whole steps. */
export function rangeOf(item: TuningDef, car: CarSpec): readonly [min: number, max: number] {
  const factor = item.absolute ? 1 : item.read(car);
  const whole = (v: number) => Math.round(v / item.step) * item.step;
  return [whole(item.range[0] * factor), whole(item.range[1] * factor)];
}

/** The factory car with kits fitted, before tuning. */
export function fit(base: CarSpec, fitted: Fitted): Build {
  const car = copy(base);
  let compound: CompoundId = 'street';
  for (const def of UPGRADES) {
    const kit = kitOf(def, fitted);
    kit.fit?.(car);
    if (kit.compound) compound = kit.compound;
  }
  return { spec: car as CarSpec, compound };
}

/** The car as it drives: kits, then the player's settings where the kits allow them. */
export function build(base: CarSpec, fitted: Fitted, tuning: Tuning): Build {
  const { spec, compound } = fit(base, fitted);
  const car = copy(spec);
  for (const item of TUNING_ITEMS) {
    const value = tuning[item.id];
    if (value === undefined || lockOf(item, fitted) !== null) continue;
    const [min, max] = rangeOf(item, spec);
    item.write(car, Math.min(max, Math.max(min, value)));
  }
  return { spec: car as CarSpec, compound };
}
