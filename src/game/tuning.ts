/**
 * What is worth adjusting by feel. ?tune=1 shows it as sliders; see tunePanel.ts. Factors apply to every car on top of
 * its own CarSpec, so 1 means "as built".
 */
export const TUNING = {
  grip: 1,
  /** Above 1 the car understeers more, below 1 the tail comes out sooner. */
  rearGrip: 1,
  yawInertia: 1,
  drag: 1,
  brakes: 1,

  springs: 1,
  damping: 1,
  frontBar: 1,
  rearBar: 1,
  /** Height of the bumps in the road. */
  roughness: 1,

  /** Keys: full locks per second when turning in, and when letting go. */
  steerIn: 9,
  steerBack: 9,
  /** Seconds to press a pedal fully with a key. */
  pedalTime: 0.22,
  /** Share of the tyres' best slip angle that full steering asks for. */
  steerPeak: 0.97,
  /** Share of that taken away at 250 km/h. */
  steerCalm: 0.25,
  /** Assisted steering: how firmly it straightens the car after you let go, and how fast. */
  holdRoad: 0.45,
  holdSpeed: 3.2,
  /** Assisted steering: how firmly it stops the car from spinning. */
  spinDamping: 0.9,

  /** km/h where the feeling of speed starts and where it is complete. */
  feelFrom: 110,
  feelTo: 285,
  /** The same on the highway, where cars go faster for longer. */
  feelToFast: 335,

  /** Share of the speed effect on the field of view; 0 keeps it fixed. */
  cameraFov: 1,
  cameraLag: 6.5,
  /** Share of the car's angle to the road that the camera follows. */
  cameraTurn: 0.55,
  /** Metres back at 1 of feel.accel; braking brings the car closer by the same amount. */
  cameraPull: 0.7,
  cameraShake: 1,
};

export type TuningKey = keyof typeof TUNING;

export const TUNING_DEFAULTS: Readonly<Record<TuningKey, number>> = { ...TUNING };

/** [label, min, max] in the order shown in the panel. */
export const TUNING_RANGES: Readonly<Record<TuningKey, readonly [label: string, min: number, max: number]>> = {
  grip: ['Tyre grip', 0.5, 1.8],
  rearGrip: ['Rear grip (low: tail-happy)', 0.75, 1.3],
  yawInertia: ['Reluctance to turn', 0.5, 2],
  drag: ['Air drag', 0.3, 2],
  brakes: ['Brake force', 0.4, 1.8],
  springs: ['Spring stiffness', 0.4, 2.5],
  damping: ['Damping', 0.2, 2.5],
  frontBar: ['Front anti-roll bar', 0, 3],
  rearBar: ['Rear anti-roll bar', 0, 3],
  roughness: ['Road roughness', 0, 5],
  steerIn: ['Key steering speed', 1, 12],
  steerBack: ['Key steering return', 2, 16],
  pedalTime: ['Key pedal time, s', 0.02, 0.8],
  steerPeak: ['Steering strength', 0.5, 1.6],
  steerCalm: ['Calmer steering at speed', 0, 0.8],
  holdRoad: ['Self-straightening', 0, 1],
  holdSpeed: ['Self-straightening speed', 0.5, 8],
  spinDamping: ['Spin protection', 0, 3],
  feelFrom: ['Speed feel starts, km/h', 0, 180],
  feelTo: ['Speed feel full, km/h', 200, 400],
  feelToFast: ['Speed feel full on the highway', 250, 450],
  cameraFov: ['Speed effect on field of view', 0, 2],
  cameraLag: ['Camera follow speed', 1.5, 20],
  cameraTurn: ['Camera turns with the car', 0, 1],
  cameraPull: ['Camera lag under thrust and braking, m', 0, 2.5],
  cameraShake: ['Camera shake', 0, 3],
};
