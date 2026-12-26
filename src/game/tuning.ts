/** Every number worth adjusting by feel. ?tune=1 shows them as sliders; see tunePanel.ts. SI units unless the label says otherwise. */
export const TUNING = {
  mass: 1350,
  /** Higher is lazier to turn in and slower to stop rotating. */
  yawInertia: 1700,

  /** Largest jet force, and the power that limits it at speed. Together with drag they set the top speed. */
  thrust: 11000,
  power: 370_000,
  boostForce: 6500,
  boostSeconds: 4,
  boostRecharge: 11,
  /** Seconds for the jets to follow the throttle. */
  spool: 0.18,
  /** N per (m/s)². */
  drag: 1.16,
  downforce: 0.6,
  coastDrag: 1.2,

  /** Share of the weight the field can push sideways. */
  grip: 1.5,
  brakeGrip: 1.3,
  /** Grip left once the car is fully sliding. */
  slideGrip: 0.78,
  /** Slip angle with the most grip, radians. Higher is softer and floatier. */
  peakSlip: 0.13,
  rearGrip: 1.25,
  handbrakeGrip: 0.42,
  /** Grip lost in standing water, at speed. */
  puddleLoss: 0.3,

  /** 1 returns the car to the road direction when you let go; 0 is raw steering. */
  assist: 1,
  /** Sideways speed the assist aims for with full steering, m/s. */
  laneSpeed: 12.5,
  /** Hardest turn the assist asks for, m/s². */
  cornering: 14,
  /** 1 settles into the next lane after a tap; 0 stops wherever the momentum ends. */
  laneAssist: 1,
  steerResponse: 5.5,
  steerSpeed: 10,

  /** What speed takes away, as shares at full speed feel: steering, side grip; and how much rougher the road gets. */
  speedSteerLoss: 0.3,
  speedGripLoss: 0.15,
  speedBusy: 0.9,

  /** Suspension: bounces per second, and damping from 0 (none) to 1 (no bounce). */
  heaveHz: 1.6,
  heaveDamping: 0.34,
  /** Lean into turns, radians at full cornering. */
  bank: 0.075,
  /** Height of the mass above the push of the pods and jets: more gives more dive and squat. */
  pitchLever: 1.25,
  roughness: 1,

  /** km/h where the feeling of speed starts and where it is complete. */
  feelFrom: 110,
  feelTo: 265,

  /** Share of the speed effect on the field of view; 0 keeps it fixed. */
  cameraFov: 1,
  cameraLag: 5.5,
  /** Metres back at 1 of feel.accel; braking brings the car closer by the same amount. */
  cameraPull: 0.85,
  cameraSurge: 0.8,
  cameraShake: 1,
};

export type TuningKey = keyof typeof TUNING;

export const TUNING_DEFAULTS: Readonly<Record<TuningKey, number>> = { ...TUNING };

/** [label, min, max] in the order shown in the panel. */
export const TUNING_RANGES: Readonly<Record<TuningKey, readonly [label: string, min: number, max: number]>> = {
  mass: ['Mass, kg', 700, 2500],
  yawInertia: ['Yaw inertia', 800, 5000],
  thrust: ['Thrust, N', 4000, 20000],
  power: ['Power, W', 120_000, 700_000],
  boostForce: ['Boost force, N', 0, 12000],
  boostSeconds: ['Boost length, s', 1, 15],
  boostRecharge: ['Boost recharge, s', 1, 30],
  spool: ['Jet lag, s', 0.02, 0.8],
  drag: ['Air drag', 0.4, 2.5],
  downforce: ['Downforce', 0, 2],
  coastDrag: ['Coasting drag, m/s²', 0, 5],
  grip: ['Side grip', 0.5, 2.5],
  brakeGrip: ['Brake grip', 0.5, 2.5],
  slideGrip: ['Grip when sliding', 0.3, 1],
  peakSlip: ['Softness (slip angle)', 0.05, 0.3],
  rearGrip: ['Rear grip bias', 0.8, 1.4],
  handbrakeGrip: ['Handbrake rear grip', 0.1, 1],
  puddleLoss: ['Grip lost in puddles', 0, 0.8],
  assist: ['Steering assist', 0, 1],
  laneAssist: ['Lane assist after a tap', 0, 1],
  laneSpeed: ['Sideways speed, m/s', 5, 25],
  cornering: ['Cornering limit, m/s²', 5, 25],
  steerResponse: ['Steering response', 1, 10],
  steerSpeed: ['Key steering speed', 2, 20],
  speedSteerLoss: ['Heavier steering at speed', 0, 0.8],
  speedGripLoss: ['Less grip at speed', 0, 0.6],
  speedBusy: ['Rougher road at speed', 0, 4],
  heaveHz: ['Suspension stiffness, Hz', 0.7, 4],
  heaveDamping: ['Suspension damping', 0.05, 1],
  bank: ['Lean into turns, rad', -0.15, 0.25],
  pitchLever: ['Dive and squat', 0, 3],
  roughness: ['Road roughness', 0, 4],
  feelFrom: ['Speed feel starts, km/h', 0, 180],
  feelTo: ['Speed feel full, km/h', 200, 400],
  cameraLag: ['Camera follow speed', 1.5, 20],
  cameraPull: ['Camera lag under thrust and braking, m', 0, 2.5],
  cameraSurge: ['Camera lag on boost, m', 0, 3],
  cameraFov: ['Speed effect on field of view', 0, 2],
  cameraShake: ['Camera shake', 0, 3],
};
