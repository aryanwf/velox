import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { DEFAULT_ASSISTS, type AssistLevels } from '../../src/game/car/aids';
import { Car, type Surface } from '../../src/game/car/car';
import { H7 } from '../../src/game/car/cars';
import { WORKING_HEAT } from '../../src/game/car/tyre';
import { withDrive, type CarSpec } from '../../src/game/car/spec';
import { neutral, type Controls } from '../../src/game/controls';
import { Simulation } from '../../src/game/simulation';
import { loadTrack } from '../../src/core/tracks';
import { pad, TrackSurface } from '../../src/game/surface';

const NONE: AssistLevels = { abs: false, traction: false, stability: false, steering: 'simulation', automatic: true };

/** One car on an endless pad. */
function testPad(speed: number, { assists = DEFAULT_ASSISTS, spec = H7, surface = pad() }: { assists?: AssistLevels; spec?: CarSpec; surface?: Surface } = {}) {
  const { player } = new Simulation(1, new EventBus());
  Object.assign(player, { speed, x: 0, s: 0, yaw: 0 });
  const car = new Car(player, spec);
  car.reset();
  const drive = (seconds: number, input: Partial<Controls>, each?: (t: number) => void) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
      car.step(SIM_DT, { ...neutral(), ...input }, assists, surface);
      if (!Number.isFinite(player.s + player.x + player.yaw + player.speed + player.roll + player.pitch + player.bob + player.rpm)) throw new Error('not finite');
      each?.(i * SIM_DT);
    }
    return player;
  };
  return { car, player, drive };
}

describe('Car on dry asphalt', () => {
  it('reaches 100 km/h in about 4 s and about 300 km/h at the top', () => {
    const { player, drive } = testPad(0);
    let to100 = 0;
    drive(40, { throttle: 1 }, (t) => (to100 ||= player.speed > 27.8 ? t : 0));
    expect(to100).toBeGreaterThan(3.4);
    expect(to100).toBeLessThan(5);
    expect(player.speed * 3.6).toBeGreaterThan(280);
    expect(player.speed * 3.6).toBeLessThan(320);
  });

  it('stops from 100 km/h in 32 to 42 m, sooner with ABS than with locked wheels', () => {
    const stop = (assists: AssistLevels) => {
      const { player, drive } = testPad(27.8, { assists });
      let at = 0;
      drive(4, { brake: 1 }, () => (at = Math.max(at, player.s)));
      return at;
    };
    const abs = stop(DEFAULT_ASSISTS);
    expect(abs).toBeGreaterThan(32);
    expect(abs).toBeLessThan(42);
    expect(stop(NONE)).toBeGreaterThan(abs);
  });

  it('corners at about 1.1 g and stays in control on full keyboard steering', () => {
    const { car, player, drive } = testPad(28);
    let sum = 0;
    let n = 0;
    drive(4, { steer: 1, throttle: 0.5 }, (t) => t > 2 && ((sum += car.lateral / 9.81), n++));
    expect(sum / n).toBeGreaterThan(0.95);
    expect(sum / n).toBeLessThan(1.25);
    expect(Math.abs(player.slip)).toBeLessThan(0.15);
  });

  it('drives the circle that its sideways acceleration asks for', () => {
    const { car, player, drive } = testPad(25);
    drive(2, { steer: 0.6, throttle: 0.35 });
    let ratio = 0;
    let n = 0;
    drive(1, { steer: 0.6, throttle: 0.35 }, () => {
      const speed = Math.hypot(player.speed, car.vx);
      ratio += (Math.abs(car.yawRate) * speed) / Math.abs(car.lateral);
      n++;
    });
    // And the path itself, not only the nose: a full turn of the velocity takes 2 pi r.
    const from = Math.atan2(car.vx, player.speed);
    let sideways = 0;
    drive(0.5, { steer: 0.6, throttle: 0.35 }, () => (sideways += car.lateral * SIM_DT));
    const turned = Math.atan2(car.vx, player.speed) - from;
    expect(ratio / n).toBeCloseTo(1, 0);
    expect(turned).toBeCloseTo(sideways / Math.hypot(player.speed, car.vx), 1);
    expect(Math.abs(turned * Math.hypot(player.speed, car.vx) - sideways)).toBeLessThan(0.08 * Math.abs(sideways));
  });

  it('full throttle in a corner turns a rear-wheel drive in, and pushes a front-wheel drive wide', () => {
    const slip = (front: number) => {
      const { player, drive } = testPad(22, { assists: NONE, spec: withDrive(H7, front) });
      drive(2, { steer: 0.13, throttle: 0.25, digital: false });
      const { yawRate } = { yawRate: Math.abs(player.slip) };
      drive(1.2, { steer: 0.13, throttle: 1, digital: false });
      return Math.abs(player.slip) - yawRate;
    };
    const [rear, all, frontDriven] = [slip(0), slip(0.4), slip(1)];
    expect(rear).toBeGreaterThan(all);
    expect(all).toBeGreaterThan(frontDriven);
    expect(rear).toBeGreaterThan(0.5);
  });

  it('warms its tyres in corners, cools them on the straight, and fades when they overheat', () => {
    const { car, drive } = testPad(28);
    const [, right] = car.tyres;
    const cold = car.tyres[0]!.temperature;
    drive(12, { steer: 1, throttle: 0.6 });
    const hot = car.tyres[0]!.temperature;
    expect(hot).toBeGreaterThan(cold + 1.5);
    expect(right!.wear).toBeGreaterThan(0);
    drive(20, { throttle: 0.3 });
    expect(car.tyres[0]!.temperature).toBeLessThan(hot);
    car.tyres[0]!.temperature = 160;
    expect(car.tyres[0]!.condition(WORKING_HEAT.street)).toBeLessThan(0.93);
  });

  it('holds still after braking, and backs up only when the brake is pressed again', () => {
    const { player, drive } = testPad(20);
    drive(6, { brake: 1 });
    const { s } = player;
    drive(2, { brake: 1 });
    expect(Math.abs(player.s - s)).toBeLessThan(0.02);
    drive(0.3, {});
    drive(1.5, { brake: 1 });
    expect(player.speed).toBeLessThan(-1);
    drive(2, { throttle: 1 });
    expect(player.speed).toBeGreaterThan(3);
  });

  it('stands still, and recovers from a handbrake slide', () => {
    const still = testPad(0);
    still.drive(5, {});
    expect(Math.abs(still.player.speed)).toBeLessThan(0.02);
    expect(Math.abs(still.player.x)).toBeLessThan(0.01);

    const { player, drive } = testPad(25);
    let most = 0;
    drive(0.7, { steer: 1, handbrake: true }, () => (most = Math.max(most, Math.abs(player.slip))));
    drive(3, { throttle: 0.6 }, () => (most = Math.max(most, Math.abs(player.slip))));
    expect(most).toBeGreaterThan(0.3);
    expect(Math.abs(player.slip)).toBeLessThan(0.05);
    expect(player.speed).toBeGreaterThan(15);
  });
});

describe('Autopilot on real corners', () => {
  it('takes every bend of the proving ground without touching a barrier, and keeps to the lanes of the track', () => {
    const track = loadTrack('proving');
    const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
    sim.mode = 'playing';
    let touched = 0;
    let lateral = 0;
    for (let i = 0; i < 40 / SIM_DT; i++) {
      sim.step(SIM_DT, neutral(), true);
      if (Math.abs(sim.player.x) > track.edge(sim.player.s, 1) - 0.5) touched++;
      lateral = Math.max(lateral, Math.abs(sim.dynamics.lateral));
    }
    expect(sim.crashes).toBe(0);
    expect(touched).toBe(0);
    expect(sim.player.s).toBeGreaterThan(850);
    expect(lateral).toBeGreaterThan(5);
  });
});

describe('Car on other ground', () => {
  it('grips less on snow than on asphalt, and least on ice', () => {
    const stop = (kind: Parameters<typeof pad>[0]) => {
      const { player, drive } = testPad(20, { surface: pad(kind) });
      let at = 0;
      drive(20, { brake: 1 }, () => (at = Math.max(at, player.s)));
      return at;
    };
    const [asphalt, snow, ice] = [stop('asphalt'), stop('packedSnow'), stop('ice')];
    expect(snow).toBeGreaterThan(asphalt * 2);
    expect(ice).toBeGreaterThan(snow * 1.8);
  });

  it('takes off over a crest and lands without harm; a bend turns the road, not the car', () => {
    const crest: Surface = { ...pad(), dip: (s) => (s > 20 && s < 45 ? -0.011 : 0) };
    const jump = testPad(36, { surface: crest });
    let air = 0;
    jump.drive(4, { throttle: 0.4 }, () => (air += jump.player.wheels.every((w) => w.load === 0) ? SIM_DT : 0));
    expect(air).toBeGreaterThan(0.1);
    expect(Math.abs(jump.player.bob)).toBeLessThan(0.05);
    expect(Math.abs(jump.player.yaw)).toBeLessThan(0.05);

    const bend: Surface = { ...pad(), curvature: () => 1 / 200 };
    const straight = testPad(20, { surface: bend, assists: NONE });
    straight.drive(2, { throttle: 0.1 });
    expect(straight.player.x).toBeCloseTo(-(38 ** 2) / 400, -0.5);
    expect(straight.player.yaw).toBeGreaterThan(0.15);
  });
});
