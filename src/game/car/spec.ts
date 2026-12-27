import type { VehicleSpec } from '../../core/types';
import { PLAYER_SPECS } from '../../core/vehicleSpecs';

/** Everything that makes one car drive differently from another. SI units: kg, m, N, N m, rad/s unless noted. */
export interface CarSpec {
  readonly name: string;
  readonly mass: number;
  readonly yawInertia: number;
  readonly rollInertia: number;
  readonly pitchInertia: number;
  /** Axles from the centre of mass, both positive. */
  readonly toFront: number;
  readonly toRear: number;
  /** Half the distance between the wheels: front, rear. */
  readonly track: readonly [number, number];
  readonly massHeight: number;
  /** Front, rear. */
  readonly radius: readonly [number, number];
  readonly wheelInertia: number;
  readonly tyres: TyreSpec;
  readonly engine: EngineSpec;
  readonly gears: {
    /** Forward ratios, first gear first. */
    readonly ratios: readonly number[];
    readonly reverse: number;
    readonly final: number;
    /** Seconds without drive while changing. */
    readonly shift: number;
  };
  readonly drive: {
    /** Share of the torque that goes to the front: 0 rear-wheel drive, 1 front-wheel drive. */
    readonly front: number;
    /** How strongly a differential ties its two sides together: share of the torque through it, and a constant part. */
    readonly lock: number;
    readonly coastLock: number;
    readonly preload: number;
  };
  readonly brakes: {
    /** Torque of all four brakes together at full pedal. */
    readonly torque: number;
    /** Share of the front brakes. */
    readonly bias: number;
    readonly handbrake: number;
    /** Share of the force lost when the discs glow. */
    readonly fade: number;
  };
  readonly suspension: {
    /** Bounces per second, and damping from 0 to 1, per axle. */
    readonly frontHz: number;
    readonly rearHz: number;
    readonly damping: number;
    /** Anti-roll bars, N per metre of difference between left and right. */
    readonly frontBar: number;
    readonly rearBar: number;
    /** Travel until the bump stops, metres. */
    readonly travel: number;
  };
  readonly aero: {
    /** N per (m/s)². */
    readonly drag: number;
    readonly frontLift: number;
    readonly rearLift: number;
  };
  /** Largest angle of the front wheels, radians. */
  readonly lock: number;
}

export interface TyreSpec {
  /** Friction at the static load on dry asphalt, per axle. */
  readonly front: number;
  readonly rear: number;
  /** Share of friction lost per doubling of the load. */
  readonly loadLoss: number;
  /** Slip angle (as a tangent) and slip ratio with the most grip. */
  readonly peakAngle: number;
  readonly peakRatio: number;
  /** Metres rolled until the tyre has built up its force. */
  readonly relaxation: number;
  readonly rolling: number;
}

export interface EngineSpec {
  /** [rpm, N m] at full throttle, rising rpm. */
  readonly torque: readonly (readonly [rpm: number, torque: number])[];
  readonly idle: number;
  readonly redline: number;
  readonly inertia: number;
  /** Drag of the closed engine at the redline. */
  readonly braking: number;
  /** Largest torque of the clutch. */
  readonly clutch: number;
}

/** Sizes and weight come from the shared spec, so that physics, hit box and model agree. */
function measures(v: VehicleSpec) {
  const cog = v.centreOfGravity;
  const [front, , rear] = v.wheels;
  return {
    name: v.name,
    mass: v.mass,
    toFront: cog[2] - front!.position[2],
    toRear: rear!.position[2] - cog[2],
    track: [v.trackFront / 2, v.trackRear / 2],
    massHeight: cog[1],
    radius: [front!.radius, rear!.radius],
  } as const;
}

/** The player's car: mid-engined, rear-wheel drive, about 335 kW. A little understeer until the throttle opens. */
export const H7: CarSpec = {
  ...measures(PLAYER_SPECS.h7),
  yawInertia: 2150,
  rollInertia: 520,
  pitchInertia: 2000,
  wheelInertia: 1.3,
  tyres: { front: 1.22, rear: 1.3, loadLoss: 0.1, peakAngle: 0.135, peakRatio: 0.11, relaxation: 0.32, rolling: 0.012 },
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

/** Most power the engine gives, W. */
export const enginePower = ({ engine }: CarSpec): number => Math.max(...engine.torque.map(([rpm, torque]) => (rpm * Math.PI * torque) / 30));

/** The same car with other driven wheels, for tests and for conversions later on. */
export const withDrive = (spec: CarSpec, front: number): CarSpec => ({ ...spec, drive: { ...spec.drive, front } });
