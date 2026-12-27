import type { VehicleSpec } from '../../core/types';
import type { VehicleModelId } from '../../core/vehicleConfig';
import { PLAYER_SPECS, TRAFFIC_SPECS } from '../../core/vehicleSpecs';
import type { CarSpec } from './spec';

/** Sizes and weight come from the shared spec, so that physics, hit box and model agree. */
function measures(name: string, v: VehicleSpec) {
  const cog = v.centreOfGravity;
  const [front, , rear] = v.wheels;
  return {
    name,
    halfLength: v.length / 2,
    halfWidth: v.width / 2,
    mass: v.mass,
    toFront: cog[2] - front!.position[2],
    toRear: rear!.position[2] - cog[2],
    track: [v.trackFront / 2, v.trackRear / 2],
    massHeight: cog[1],
    radius: [front!.radius, rear!.radius],
  } as const;
}

/** Mid-engined, rear-wheel drive, about 335 kW. A little understeer until the throttle opens. */
export const H7: CarSpec = {
  ...measures('Tessark 31', PLAYER_SPECS.h7),
  yawInertia: 2150,
  rollInertia: 520,
  pitchInertia: 2000,
  wheelInertia: 1.3,
  tyres: { front: 1.22, rear: 1.3, snow: 'winter', loadLoss: 0.1, peakAngle: 0.135, peakRatio: 0.11, relaxation: 0.32, rolling: 0.012 },
  engine: {
    torque: [[600, 240], [1500, 350], [2800, 450], [4200, 520], [5600, 525], [6600, 490], [7400, 430], [7900, 300]],
    idle: 900,
    redline: 7500,
    inertia: 0.17,
    braking: 95,
    clutch: 900,
  },
  gears: { ratios: [3.05, 2.12, 1.58, 1.24, 1.0, 0.82], reverse: 3.1, final: 3.75, shift: 0.11 },
  drive: { front: 0, lock: 0.45, coastLock: 0.3, preload: 60 },
  brakes: { torque: 7600, bias: 0.6, handbrake: 2600, fade: 0.4 },
  suspension: { frontHz: 1.9, rearHz: 2.05, damping: 0.55, frontBar: 21000, rearBar: 13000, travel: 0.09 },
  aero: { drag: 0.42, frontLift: 0.28, rearLift: 0.4 },
  lock: 0.6,
};

/** Four driven wheels, a short wheelbase and a two-litre turbo, about 200 kW: nothing below 2500 rpm, then all of it at once. */
export const HATCH: CarSpec = {
  ...measures('Rally hatch', PLAYER_SPECS.hatch),
  yawInertia: 1600,
  rollInertia: 450,
  pitchInertia: 1550,
  wheelInertia: 1.1,
  tyres: { front: 1.16, rear: 1.18, snow: 'studded', loadLoss: 0.09, peakAngle: 0.145, peakRatio: 0.12, relaxation: 0.34, rolling: 0.013 },
  engine: {
    torque: [[600, 130], [1500, 200], [2200, 310], [2800, 410], [3400, 430], [4400, 415], [5300, 360], [6200, 295], [6900, 210]],
    idle: 950,
    redline: 6700,
    inertia: 0.14,
    braking: 75,
    clutch: 750,
  },
  gears: { ratios: [3.2, 2.2, 1.65, 1.3, 1.06, 0.88], reverse: 3.3, final: 4.1, shift: 0.13 },
  drive: { front: 0.45, lock: 0.4, coastLock: 0.25, preload: 70 },
  brakes: { torque: 6000, bias: 0.62, handbrake: 2600, fade: 0.45 },
  suspension: { frontHz: 1.7, rearHz: 1.8, damping: 0.5, frontBar: 13000, rearBar: 13000, travel: 0.13 },
  aero: { drag: 0.47, frontLift: 0.12, rearLift: 0.3 },
  lock: 0.65,
};

/** A big V8 in front, about 355 kW, a live rear axle and a soft chassis: strong from idle, heavy in bends, and loose under throttle. */
export const MUSCLE: CarSpec = {
  ...measures('Muscle coupe', PLAYER_SPECS.muscle),
  yawInertia: 2900,
  rollInertia: 640,
  pitchInertia: 2800,
  wheelInertia: 1.5,
  tyres: { front: 1.12, rear: 1.28, snow: 'winter', loadLoss: 0.11, peakAngle: 0.155, peakRatio: 0.125, relaxation: 0.38, rolling: 0.013 },
  engine: {
    torque: [[600, 505], [1500, 660], [2400, 755], [3200, 780], [4000, 750], [4800, 680], [5500, 575], [6000, 400]],
    idle: 750,
    redline: 5700,
    inertia: 0.26,
    braking: 110,
    clutch: 1300,
  },
  gears: { ratios: [2.7, 1.85, 1.38, 1.08, 0.86], reverse: 2.8, final: 3.4, shift: 0.17 },
  drive: { front: 0, lock: 0.5, coastLock: 0.3, preload: 90 },
  brakes: { torque: 7000, bias: 0.63, handbrake: 2800, fade: 0.55 },
  suspension: { frontHz: 1.5, rearHz: 1.6, damping: 0.45, frontBar: 19000, rearBar: 11000, travel: 0.12 },
  aero: { drag: 0.5, frontLift: 0.02, rearLift: 0.1 },
  lock: 0.6,
};

/** Four driven wheels and a two-litre turbo with more breath than the hatch's, about 285 kW: steady, quick out of bends, a little heavy. */
export const RALLY: CarSpec = {
  ...HATCH,
  ...measures('Rally saloon', PLAYER_SPECS.rally),
  yawInertia: 2250,
  rollInertia: 540,
  pitchInertia: 2150,
  tyres: { ...HATCH.tyres, front: 1.26, rear: 1.28 },
  engine: { ...HATCH.engine, torque: [[600, 180], [1500, 295], [2200, 455], [2800, 590], [3400, 615], [4400, 590], [5300, 515], [6200, 420], [6900, 295]], clutch: 1080 },
  brakes: { torque: 7300, bias: 0.61, handbrake: 2800, fade: 0.4 },
  suspension: { frontHz: 1.75, rearHz: 1.85, damping: 0.52, frontBar: 16000, rearBar: 15000, travel: 0.12 },
  aero: { drag: 0.5, frontLift: 0.16, rearLift: 0.42 },
};

/** A front engine set far back, rear-wheel drive, about 435 kW: calm at speed, balanced, and quick to forgive. */
export const GT: CarSpec = {
  ...H7,
  ...measures('GT', PLAYER_SPECS.gt),
  yawInertia: 2550,
  rollInertia: 560,
  pitchInertia: 2450,
  tyres: { ...H7.tyres, front: 1.29, rear: 1.4 },
  engine: { ...H7.engine, torque: [[600, 380], [1500, 600], [2400, 775], [3500, 810], [4800, 790], [5800, 715], [6600, 625], [7200, 425]], redline: 6900, clutch: 1300 },
  gears: { ratios: [3.2, 2.2, 1.62, 1.26, 1.0, 0.8], reverse: 3.1, final: 3.35, shift: 0.1 },
  brakes: { torque: 8200, bias: 0.6, handbrake: 2700, fade: 0.35 },
  aero: { drag: 0.36, frontLift: 0.2, rearLift: 0.32 },
};

/** Not settled yet: opponents who drive it hard on Copperyard still spin. Mid-engined with an electric front axle, about 740 kW and a lot of downforce: ahead of everything on asphalt, and at a price. */
export const HYPER: CarSpec = {
  ...H7,
  ...measures('Hypercar', PLAYER_SPECS.hyper),
  yawInertia: 2050,
  rollInertia: 500,
  pitchInertia: 1950,
  tyres: { ...H7.tyres, front: 1.4, rear: 1.52, snow: 'street' },
  engine: { ...H7.engine, torque: [[600, 420], [1500, 640], [2800, 840], [4200, 930], [5800, 950], [7000, 930], [8000, 850], [8600, 600]], redline: 8300, inertia: 0.15, clutch: 1600 },
  gears: { ratios: [3.1, 2.25, 1.72, 1.36, 1.1, 0.9, 0.74], reverse: 3.1, final: 3.6, shift: 0.06 },
  drive: { front: 0.35, lock: 0.4, coastLock: 0.45, preload: 90 },
  brakes: { torque: 10500, bias: 0.58, handbrake: 2700, fade: 0.12 },
  suspension: { frontHz: 2, rearHz: 2.1, damping: 0.55, frontBar: 24000, rearBar: 15000, travel: 0.09 },
  aero: { drag: 0.44, frontLift: 0.75, rearLift: 1.1 },
};

/** Patrol saloon: long, heavy, all four wheels driven by about 310 kW, and brakes to match. Not for sale. */
export const PATROL_CAR: CarSpec = {
  ...measures('Patrol car', TRAFFIC_SPECS.find((v) => v.name === 'police')!),
  yawInertia: 3200,
  rollInertia: 720,
  pitchInertia: 3100,
  wheelInertia: 1.5,
  tyres: { front: 1.2, rear: 1.22, snow: 'winter', loadLoss: 0.09, peakAngle: 0.14, peakRatio: 0.115, relaxation: 0.36, rolling: 0.013 },
  engine: {
    torque: [[600, 290], [1500, 420], [2200, 510], [3200, 555], [4500, 570], [5300, 555], [6000, 490], [6600, 350]],
    idle: 750,
    redline: 6200,
    inertia: 0.24,
    braking: 105,
    clutch: 1150,
  },
  gears: { ratios: [3.3, 2.2, 1.6, 1.25, 1.0, 0.8], reverse: 3.2, final: 3.4, shift: 0.13 },
  drive: { front: 0.4, lock: 0.35, coastLock: 0.2, preload: 60 },
  brakes: { torque: 9800, bias: 0.62, handbrake: 2800, fade: 0.25 },
  suspension: { frontHz: 1.7, rearHz: 1.75, damping: 0.55, frontBar: 24000, rearBar: 17000, travel: 0.11 },
  aero: { drag: 0.5, frontLift: 0.08, rearLift: 0.14 },
  lock: 0.6,
};

export interface PlayableCar {
  readonly model: VehicleModelId;
  readonly name: string;
  readonly summary: string;
  /** Credits; 0 for the car everybody starts with. */
  readonly price: number;
  /** Whether Vehicles can draw it. Until then it is not on sale, and opponents drive the H7 instead. Set it to true in the PR that brings the model. */
  readonly modelled: boolean;
  readonly spec: CarSpec;
}

/** Every car that can be driven. A new one needs an entry here, its size in core/vehicleSpecs.ts and a model from Vehicles. */
export const CARS: readonly PlayableCar[] = [
  { model: 'h7', name: H7.name, summary: 'Mid-engined, rear-wheel drive, off-white with a green band.', price: 0, modelled: true, spec: H7 },
  { model: 'hatch', name: HATCH.name, summary: 'Small, four-wheel drive and turbocharged. Left behind on asphalt, at home on snow and ice.', price: 8000, modelled: true, spec: HATCH },
  { model: 'muscle', name: MUSCLE.name, summary: 'A big V8 and rear-wheel drive. Leaves hard, slides early and needs room to stop.', price: 9000, modelled: true, spec: MUSCLE },
  { model: 'rally', name: RALLY.name, summary: 'Four doors, four driven wheels and a big turbo. Quick on every road, quickest on a loose one.', price: 14000, modelled: true, spec: RALLY },
  { model: 'gt', name: GT.name, summary: 'A front engine, a long hood and rear-wheel drive. Fast, calm and at home on long roads.', price: 26000, modelled: true, spec: GT },
  { model: 'hyper', name: HYPER.name, summary: 'Two motors, four driven wheels and a wing that works. Nothing on asphalt keeps up.', price: 60000, modelled: false, spec: HYPER },
];

/** What each car is for, in two or three words for the list in the garage. */
export const STRENGTHS: Readonly<Partial<Record<VehicleModelId, string>>> = {
  h7: 'Fast bends',
  hatch: 'Snow and ice',
  muscle: 'Straight lines',
  rally: 'Every kind of road',
  gt: 'Long roads',
  hyper: 'Highest top speed',
};

export const carOf = (model: VehicleModelId): PlayableCar => CARS.find((c) => c.model === model && c.modelled) ?? CARS[0]!;
