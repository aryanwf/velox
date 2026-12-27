import { createPlayerState } from '../racer';
import { DEFAULT_ASSISTS } from '../car/aids';
import { Car } from '../car/car';
import type { CompoundId } from '../car/ground';
import { enginePower, type CarSpec } from '../car/spec';
import { neutral } from '../controls';
import { pad } from '../surface';
import { SIM_DT } from '../../core/config';
import { LAP_CAR, racingLine } from '../../core/racingLine';
import { loadTrack } from '../../core/tracks';

/** A car as it stands: its spec with everything fitted and set, and its tyres. */
export interface Build {
  readonly spec: CarSpec;
  readonly compound: CompoundId;
}

/** Measured on the test pad and calculated for a lap, the same way for every car. */
export interface Figures {
  /** Seconds from 0 to 100 km/h. */
  readonly sprint: number;
  /** m/s */
  readonly topSpeed: number;
  /** Metres from 100 km/h to a stop. */
  readonly braking: number;
  /** Most sideways acceleration at 100 km/h, in g. */
  readonly cornering: number;
  /** 0 to 1000 */
  readonly rating: number;
}

const HUNDRED = 100 / 3.6;
/** Rating of the stock H7, and how much one per cent of lap time is worth. */
const PAR = 500;
const PER_CENT = 24;
/** A slow and a fast circuit, so that neither grip nor power alone makes a good car. */
const CIRCUITS = ['copperyard', 'ringway'] as const;
/** Lap times of the stock H7 there, seconds, from this same calculation. */
let par: number[] | null = null;

const known = new Map<string, Figures>();

function onPad(build: Build, speed: number) {
  const player = createPlayerState();
  player.speed = speed;
  const car = new Car(player, build.spec);
  car.compound = build.compound;
  car.reset();
  const ground = pad();
  return {
    player,
    car,
    drive: (throttle: number, brake: number, steer = 0) => car.step(SIM_DT, { ...neutral(), throttle, brake, steer, digital: false }, DEFAULT_ASSISTS, ground),
  };
}

/** Where the engine and the air hold each other, in the best gear. */
function topSpeed(spec: CarSpec): number {
  const radius = spec.radius[spec.drive.front > 0.5 ? 0 : 1];
  const { car } = onPad({ spec, compound: 'street' }, 0);
  let best = 0;
  for (const ratio of spec.gears.ratios) {
    for (let v = 20; v < 130; v += 0.5) {
      const rpm = ((v / radius) * ratio * spec.gears.final * 30) / Math.PI;
      if (rpm > spec.engine.redline) break;
      const push = (car.drivetrain.torque(rpm) * ratio * spec.gears.final) / radius;
      if (push > spec.aero.drag * v * v + spec.tyres.rolling * spec.mass * 9.81) best = Math.max(best, v);
    }
  }
  return best;
}

function laps({ spec }: Build, cornering: number): number[] {
  const lift = (spec.aero.frontLift + spec.aero.rearLift) / (spec.mass * 9.81);
  return CIRCUITS.map(
    (id) =>
      racingLine(loadTrack(id)).for({
        grip: cornering * 0.85,
        // The engine does nothing while the gears change.
        power: (enginePower(spec) * (0.97 - 1.1 * spec.gears.shift)) / spec.mass,
        brakes: cornering * 9.81 * (0.9 - 0.12 * spec.brakes.fade),
        drag: spec.aero.drag / spec.mass,
        downforce: lift,
        clearance: LAP_CAR.clearance,
      }).time,
  );
}

/** Drives the car on the pad to find its figures. Remembered, because the garage asks for every option at once. */
export function measure(build: Build, stock: Build): Figures {
  const key = JSON.stringify(build);
  let figures = known.get(key);
  if (figures) return figures;

  const launch = onPad(build, 0);
  let sprint = 0;
  while (launch.player.speed < HUNDRED && sprint < 20) {
    launch.drive(1, 0);
    sprint += SIM_DT;
  }
  const stop = onPad(build, HUNDRED);
  while (stop.player.speed > 0.3 && stop.player.s < 200) stop.drive(0, 1);
  const turn = onPad(build, HUNDRED);
  let cornering = 0;
  for (let i = 1; i <= 240; i++) {
    turn.drive(0.45, 0, 1);
    if (i > 120) cornering += Math.abs(turn.car.lateral) / 9.81 / 120;
  }
  const times = laps(build, cornering);
  if (!par) {
    if (JSON.stringify(stock) === key) par = times;
    else measure(stock, stock);
  }
  const gain = times.reduce((sum, time, i) => sum + (par![i]! - time) / par![i]!, 0) / times.length;
  const rating = Math.round(Math.min(1000, Math.max(0, PAR + gain * 100 * PER_CENT)));
  figures = { sprint, topSpeed: topSpeed(build.spec), braking: stop.player.s, cornering, rating };
  known.set(key, figures);
  return figures;
}
