import type { Assists } from '../../core/preferences';
import type { Controls } from '../controls';
import { TUNING } from '../tuning';
import type { Wheels } from './drivetrain';
import type { CarSpec } from './spec';
import { slipFor, type Tyre } from './tyre';

const G = 9.81;
/** Below this speed the wheels are steered by angle alone, m/s. */
const WALKING = 7;
/** Seconds for which stability control stays out of the way after the handbrake. */
const SLIDE_WINDOW = 1.6;

/**
 * The quick hand: extra help for a person with the standard aids on asphalt, dry or wet. A key that is held turns the
 * car harder and sooner and a slide is caught earlier; a tap stays nearly as gentle as it was. Autopilots, opponents
 * and the ratings of the garage drive with DEFAULT_ASSISTS, which do without it.
 */
const QUICK = {
  /** Seconds a key counts as a tap, and seconds from there to the full help. */
  tap: 0.07,
  full: 0.06,
  /** Turning of the whole car towards what is asked, per second: on the way into a bend and out of a slide. */
  into: 16,
  catch: 12,
  /** For so many seconds of a new turn the car is swung this much past what is asked, to bring the tail round. */
  swing: 0.6,
  swingTime: 0.3,
  /** The most it adds, rad/s². */
  most: 8,
  /** Rear slip at which stability control steps in, for 0.15 without. */
  slip: 0.11,
  /** From this speed, m/s, over so much more, the help to turn in falls to a third: a motorway is no place for twitches. */
  calmFrom: 45,
  calmOver: 25,
};

/** After so many seconds without steering, only a real spin is caught: the car must not drive round bends by itself. */
const HANDS_OFF = 0.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const approach = (from: number, to: number, step: number) => from + clamp(to - from, -step, step);

export interface AssistLevels {
  readonly abs: boolean;
  readonly traction: boolean;
  readonly stability: boolean;
  /** assisted: steers into slides and straightens up by itself. normal: limits the angle at speed. simulation: neither. */
  readonly steering: 'assisted' | 'normal' | 'simulation';
  /** The gearbox changes by itself. */
  readonly automatic: boolean;
  /** A person's own aids: with steering and stability help on, the car answers and catches itself sooner, see QUICK. */
  readonly quick?: boolean;
}

/** The aids that belong to the player's choices in the settings. */
export const assistLevels = (a: Assists): AssistLevels => ({
  abs: a.abs === 'on',
  traction: a.traction === 'on',
  stability: a.stability === 'on',
  steering: a.steering,
  automatic: a.gearbox === 'automatic',
  quick: true,
});

export const DEFAULT_ASSISTS: AssistLevels = { abs: true, traction: true, stability: true, steering: 'assisted', automatic: true };

/** What the aids know about the car. Speeds are along the nose and to its right. */
export interface CarView {
  spec: CarSpec;
  u: number;
  w: number;
  yaw: number;
  yawRate: number;
  /** Speed across the road, m/s, + is right. */
  across: number;
  /** Friction of the ground times that of the tyres. */
  grip: number;
  /** Mean Ground.peak and Ground.shape under the wheels: on snow slides are normal, and the aids allow them. */
  peak: number;
  shape: number;
  /** Curvature of the road, 1/m, + bends right. */
  bend: number;
  gear: number;
  tyres: readonly Tyre[];
  /** Heat of the brakes, by wheel. */
  heat: readonly { readonly brakeHeat: number }[];
  /** Share of full throttle that the driven tyres can put down. */
  launch: number;
}

export interface Order {
  /** Angle of the front wheels, radians, + points right. */
  angle: number;
  steer: number;
  throttle: number;
  brake: number;
  /** Turning added to the car as a whole, rad/s², + to the left. */
  yaw: number;
  /** Torque per wheel. */
  brakes: Wheels;
  /** A gear to change to, or null. */
  gear: number | null;
}

/** Everything between the driver's hands and feet and the car: ramps for keys, steering help, ABS, traction and stability control. */
export class Aids {
  /** Whether ABS or traction and stability control are working right now, for the dashboard. */
  absActive = false;
  tractionActive = false;
  stabilityActive = false;
  /** Keeps the quick hand away for a whole run: in drift events, and off the city's streets. */
  plain = false;
  /** Seconds for which it stays away after touching a wall, where it must not help to ride along. */
  wall = 0;
  private steer = 0;
  private throttle = 0;
  private brake = 0;
  private angle = 0;
  private cut = 1;
  private slideTime = 0;
  /** Seconds the steering has been held to one side; whether the quick hand is this driver's, and whether it is at work. */
  private pressed = 0;
  /** Seconds since a steering key or stick was last used. */
  private idle = Infinity;
  private player = false;
  private helped = false;
  /** The brake has been let go since the car came to a stop. */
  private mayReverse = false;
  private readonly release: Wheels = [1, 1, 1, 1];
  private readonly held = { up: false, down: false };
  private readonly order: Order = { angle: 0, steer: 0, throttle: 0, brake: 0, yaw: 0, brakes: [0, 0, 0, 0], gear: null };

  reset(): void {
    this.steer = this.throttle = this.brake = this.angle = this.slideTime = this.pressed = this.wall = 0;
    this.idle = Infinity;
    this.cut = 1;
    this.release.fill(1);
    this.absActive = this.tractionActive = this.stabilityActive = false;
  }

  drive(dt: number, input: Controls, assists: AssistLevels, car: CarView): Order {
    const { order } = this;
    // A handbrake slide stays the driver's own until it is over.
    this.wall = Math.max(0, this.wall - dt);
    this.player = !this.plain && assists.quick === true && assists.steering === 'assisted' && assists.stability && car.peak < 1.5;
    this.helped = this.player && this.wall === 0 && this.slideTime === 0 && !input.handbrake;
    order.yaw = 0;
    order.gear = this.gears(input, assists, car);
    this.pedals(dt, input, assists, car);
    order.angle = this.wheel(dt, input, assists, car);
    order.steer = this.steer;
    this.brakes(dt, input, assists, car);
    return order;
  }

  private gears(input: Controls, { automatic }: AssistLevels, { gear, u }: CarView): number | null {
    const { held } = this;
    const up = input.shiftUp && !held.up;
    const down = input.shiftDown && !held.down;
    held.up = input.shiftUp;
    held.down = input.shiftDown;
    if (up) return gear + 1;
    if (down && (gear > 1 || u < 3)) return gear - 1;
    if (!automatic) return null;
    // The brake stops the car and holds it. Pressed again at a standstill it backs up; the throttle goes forward again.
    if (Math.abs(u) > 1) this.mayReverse = false;
    else if (input.brake < 0.1) this.mayReverse = true;
    if (gear > 0 && this.mayReverse && u < 0.6 && input.brake > 0.5 && input.throttle < 0.1) return -1;
    if (gear < 1 && u > -1.5 && input.throttle > 0.1) return 1;
    return null;
  }

  private pedals(dt: number, input: Controls, { automatic, traction, stability }: AssistLevels, car: CarView): void {
    const { order } = this;
    // In reverse the automatic swaps the pedals, as the keys mean direction there.
    const swap = automatic && car.gear < 0;
    const go = swap ? input.brake : input.throttle;
    const stop = swap ? input.throttle : input.brake;
    // Keys press the pedals progressively; analogue pedals pass through almost unchanged.
    const rise = input.digital ? 1 / TUNING.pedalTime : 12;
    this.throttle = approach(this.throttle, go, dt * (go > this.throttle ? rise : 9));
    this.brake = approach(this.brake, stop, dt * (stop > this.brake ? rise * 1.3 : 10));

    const { tyres, u, w, yawRate, spec } = car;
    const front = spec.drive.front;
    let cut = 1;
    if (traction) {
      // Lets the tyres work a little past their peak, more of it at low speed for a lively launch.
      let spinning = -Infinity;
      for (let i = 0; i < 4; i++) {
        if (!(i < 2 ? front > 0 : front < 1)) continue;
        const t = tyres[i]!;
        spinning = Math.max(spinning, t.ratio > 0 ? t.rho * Math.min(1, Math.abs(t.ratio) / (spec.tyres.peakRatio * car.peak) + 0.35) : 0);
      }
      cut = clamp(1 - (spinning - 1.05) * 0.9, 0.06, 1);
    }
    if (stability && this.slideTime === 0 && u > 8) {
      const rear = Math.abs(Math.atan2(w + yawRate * spec.toRear, u));
      cut = Math.min(cut, clamp(1 - (rear - (this.helped ? QUICK.slip + 0.02 : 0.17) * car.peak) * 5, 0.15, 1));
    }
    this.cut += (cut - this.cut) * Math.min(1, dt * (cut < this.cut ? 40 : 9));
    this.tractionActive = this.cut < 0.9 && this.throttle > 0.2;
    // The engine is held at what the tyres can take; cutting back afterwards only has to catch the rest.
    const asked = this.throttle * this.cut;
    const most = traction && tyres[2]!.limit > 0 ? Math.max(0.05, car.launch * 1.12) : 1;
    order.throttle = Math.min(asked, most);
    if (asked > most * 1.02) this.tractionActive = true;
    order.brake = this.brake;
  }

  private wheel(dt: number, input: Controls, { steering }: AssistLevels, car: CarView): number {
    const { spec, u, w, yaw, yawRate, across, grip } = car;
    const speed = Math.abs(u);
    const fast = clamp(speed / 70, 0, 1);
    // Keys turn the wheel at a human pace, slower at speed, and let go of it faster.
    const letGo = input.steer === 0 || input.steer * this.steer < 0;
    this.pressed = letGo ? 0 : this.pressed + dt;
    this.idle = input.steer === 0 ? this.idle + dt : 0;
    const calm = 1 - 0.67 * clamp((speed - QUICK.calmFrom) / QUICK.calmOver, 0, 1);
    const firm = this.helped ? clamp((this.pressed - QUICK.tap) / QUICK.full, 0, 1) * calm : 0;
    const rate = input.digital ? (letGo ? TUNING.steerBack : TUNING.steerIn * (1 - 0.55 * fast * (1 - firm))) : 14;
    this.steer = approach(this.steer, input.steer, dt * rate);

    const walking = clamp(1 - (speed - WALKING * 0.5) / WALKING, 0, 1);
    let direct = this.steer * spec.lock * (steering === 'simulation' ? 1 : 0.85);
    let wanted = direct;
    if (steering !== 'simulation' && u > 0) {
      const peak = spec.tyres.peakAngle * car.peak;
      const wheelbase = spec.toFront + spec.toRear;
      // Angle at which the front tyres give their best in a steady corner at this speed.
      const useful = Math.min(spec.lock, (wheelbase * grip * G) / Math.max(25, u * u) + peak * TUNING.steerPeak);
      if (steering === 'normal') {
        const slide = Math.atan2(w, Math.max(4, u));
        const help = Math.sign(slide) * Math.max(0, Math.abs(slide) - 0.05) * 0.6;
        wanted = this.steer * useful + help;
      } else {
        // Aim the front wheels relative to where the front axle is really going. That is countersteering by itself:
        // the driver only says how hard to turn, and the car can be caught in any slide.
        const going = Math.atan2(w - yawRate * spec.toFront, Math.max(4, u));
        const most = grip * G;
        // The bend itself is steered as far as the help reaches; the keys come on top. Tight corners are the driver's job.
        const reach = input.across === undefined ? TUNING.holdRoad : 0.92;
        const along = clamp((car.bend * u * u) / most, -reach, reach);
        let share = along + this.steer * TUNING.steerPeak * (1 - TUNING.steerCalm * fast * (1 - firm));
        const idle = 1 - Math.min(1, Math.abs(this.steer) * 5);
        if (idle > 0) {
          // Hands off, or an autopilot: bring the car to the wanted speed across the road, by default none.
          const target = input.across ?? 0;
          const limit = input.across === undefined ? TUNING.holdRoad : 0.88;
          // As a share of the grip, so that it stays calm where there is little of it.
          const pull = clamp(((target - across) * TUNING.holdSpeed) / Math.sqrt(Math.max(most, 1) * 11.5), -limit, limit);
          const heading = yaw + Math.atan2(target, Math.max(6, u));
          share += (pull + clamp((heading * 0.9) / car.peak, -limit, limit) * 0.5) * idle;
          // At walking pace the wheels simply point along the bend.
          const turn = car.bend + (heading * 1.6) / Math.max(4, u) + (pull * most) / Math.max(16, u * u);
          direct += clamp(Math.atan(wheelbase * turn), -spec.lock, spec.lock) * idle;
        }
        if (this.helped && u > 8) {
          const swing = 1 + QUICK.swing * clamp(2 - this.pressed / (QUICK.swingTime * 0.5), 0, 1) * firm;
          const asked = (-(clamp(share, -1, 1) * most) / u) * swing;
          const error = asked - yawRate;
          // No more turning in once the tail is out: that would spin it.
          const tail = Math.abs(Math.atan2(w + yawRate * spec.toRear, u));
          const lagging = error * asked > 0 ? firm * (1 - clamp((tail - 0.06) / 0.05, 0, 1)) : 0;
          // Only too much turning is a spin: a car that is not turning enough, hands off, is left to run wide.
          const spinning = clamp((Math.abs(yawRate) - Math.abs(asked) - 0.35) / 0.3, 0, 1);
          const slipping = this.idle > HANDS_OFF ? 0 : clamp((Math.abs(Math.atan2(w, u)) - 0.04) / 0.05, 0, 1);
          const sliding = Math.max(slipping, lagging > 0 ? 0 : spinning);
          let push = error * Math.max(lagging * QUICK.into, sliding * QUICK.catch);
          // Never the nose further from the way the car is going: at most the spin is taken out of it.
          if (sliding > 0 && push * w > 0) push = yawRate * w > 0 ? -yawRate * sliding * QUICK.catch : 0;
          this.order.yaw = clamp(push, -QUICK.most, QUICK.most);
        }
        // Rotation beyond what the corner needs is the start of a spin.
        const turning = -(clamp(share, -1, 1) * most) / Math.max(8, u);
        const spin = yawRate - turning;
        share = clamp(share + spin * TUNING.spinDamping, -1, 1);
        wanted = going + slipFor(share * 0.985, car.shape) * peak;
      }
      wanted = wanted * (1 - walking) + direct * walking;
    }
    const swivel = steering === 'simulation' ? 2.2 : this.helped ? 9 : 4.5;
    this.angle = approach(this.angle, clamp(wanted, -spec.lock, spec.lock), dt * swivel);
    return this.angle;
  }

  private brakes(dt: number, input: Controls, { abs, stability }: AssistLevels, car: CarView): void {
    const { spec, tyres, u, w, yawRate } = car;
    const { order, release } = this;
    const { torque, bias, handbrake } = spec.brakes;
    this.absActive = this.stabilityActive = false;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const tired = 1 - spec.brakes.fade * clamp((car.heat[i]!.brakeHeat - 0.35) / 0.5, 0, 1);
      let press = (this.brake * torque * TUNING.brakes * tired * (front ? bias : 1 - bias)) / 2;
      const t = tyres[i]!;
      if (abs && Math.abs(u) > 2) {
        // Eases off as the wheel starts to lock, and sooner while it also has to steer.
        const locking = t.ratio < 0 ? t.rho : 0;
        // Never more than the tyre can hold beside its share of the corner, whatever the brakes could do.
        const hold = Math.sqrt(Math.max(0, t.limit ** 2 - t.right ** 2)) * spec.radius[front ? 0 : 1];
        const wanted = clamp(1.04 - (locking - 0.9) * 0.6, 0.15, 1.04);
        release[i]! += (wanted - release[i]!) * Math.min(1, dt * (wanted < release[i]! ? 60 : 30));
        const most = hold * release[i]!;
        if (press > most) {
          press = most;
          if (this.brake > 0.2) this.absActive = true;
        }
      }
      // With stability control on, the handbrake starts a slide but does not finish it as a spin.
      const angle = stability && u > 4 ? Math.abs(Math.atan2(w, u)) : 0;
      if (input.handbrake && !front) press += (handbrake / 2) * clamp(1 - (angle - 0.35) * 4, 0, 1);
      order.brakes[i] = press;
    }

    this.slideTime = input.handbrake ? SLIDE_WINDOW : Math.max(0, this.slideTime - dt);
    // Steering against a slide says that it is over.
    if (this.player && !input.handbrake && input.steer * w > 0) this.slideTime = 0;
    if (!stability || this.slideTime > 0 || u < 8) return;
    const rear = Math.atan2(w + yawRate * spec.toRear, u);
    const over = Math.abs(rear) - (this.helped ? QUICK.slip : 0.15) * car.peak;
    if (over > 0) {
      // The tail steps out to the side it slides to; braking the front wheel on that side turns the nose back.
      const outer = rear > 0 ? 1 : 0;
      order.brakes[outer]! += Math.min(2600, over * 16000);
      this.stabilityActive = true;
    }
  }
}
