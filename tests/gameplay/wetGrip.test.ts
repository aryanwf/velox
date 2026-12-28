import { describe, expect, it, vi } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { DEFAULT_ASSISTS } from '../../src/game/car/aids';
import { Car, type Surface } from '../../src/game/car/car';
import { H7 } from '../../src/game/car/cars';
import { GROUND, mixGround, type CompoundId, type GroundKind } from '../../src/game/car/ground';
import { neutral, type Controls } from '../../src/game/controls';
import { Simulation } from '../../src/game/simulation';
import { pad } from '../../src/game/surface';
import { openSession } from './openSession';

/** A warm car at a steady speed on an endless pad. */
function rig(kmh: number, compound: CompoundId, surface: Surface) {
  const { player } = new Simulation(1, new EventBus());
  const target = kmh / 3.6;
  Object.assign(player, { speed: target, x: 0, s: 0, yaw: 0 });
  const car = new Car(player, H7);
  car.compound = compound;
  car.reset();
  for (const tyre of car.tyres) tyre.temperature = 70;
  const drive = (seconds: number, input: Partial<Controls>, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
      const throttle = Math.min(1, Math.max(0, (target - player.speed) * 0.6 + 0.4));
      car.step(SIM_DT, { ...neutral(), throttle, ...input }, DEFAULT_ASSISTS, surface);
      each?.();
    }
  };
  return { car, player, drive };
}

/** Sideways acceleration in g with full key steering. */
function cornering(kind: GroundKind, compound: CompoundId = 'street', kmh = 100): number {
  const { car, drive } = rig(kmh, compound, pad(kind));
  drive(3, { steer: 1 });
  let sum = 0;
  let n = 0;
  drive(2, { steer: 1 }, () => ((sum += Math.abs(car.lateral) / 9.81), n++));
  return sum / n;
}

/** A bend with a puddle under the two wheels of one side for 0.6 s: how far off the same bend without it two seconds on, and the slip. */
function puddle(compound: CompoundId, side: 0 | 1) {
  let wheel = 0;
  let wet = false;
  const surface: Surface = {
    under: (_x, _s, _speed, out) => {
      out.kind = 'wetAsphalt';
      out.other = 'puddle';
      out.share = wet && wheel++ % 2 === side ? 1 : 0;
      return 0;
    },
    curvature: () => 0,
  };
  const run = (hit: boolean) => {
    wet = false;
    const { player, drive } = rig(80, compound, surface);
    drive(2.5, { steer: 1 });
    let slip = 0;
    const note = () => (slip = Math.max(slip, Math.abs(player.slip)));
    wet = hit;
    wheel = 0;
    drive(0.6, { steer: 1 }, note);
    wet = false;
    drive(1.4, { steer: 1 }, note);
    return { x: player.x, s: player.s, slip };
  };
  const clean = run(false);
  const hit = run(true);
  return { off: Math.hypot(hit.x - clean.x, hit.s - clean.s), slip: hit.slip };
}

describe('The wet city', () => {
  it('turns nearly as hard as the dry one, and a little less', () => {
    for (const kmh of [60, 100, 160]) {
      const dry = cornering('asphalt', 'street', kmh);
      const wet = cornering('wetAsphalt', 'street', kmh);
      expect(wet).toBeGreaterThan(dry * 0.9);
      expect(wet).toBeLessThan(dry * 0.97);
    }
  });

  it('leaves semi-slicks drivable and rain tyres best', () => {
    const [slick, street, rain] = (['slick', 'street', 'rain'] as const).map((c) => cornering('wetAsphalt', c));
    expect(slick).toBeGreaterThan(0.8);
    expect(street).toBeGreaterThan(slick! * 1.06);
    expect(rain).toBeGreaterThan(street! * 1.03);
    expect(cornering('puddle', 'slick')).toBeGreaterThan(0.65);
    expect(cornering('puddle', 'rain')).toBeGreaterThan(cornering('puddle', 'street'));
  });

  it.each(['street', 'slick'] as const)('lets a puddle under one side be felt without throwing the car off, on %s tyres', (compound) => {
    for (const side of [0, 1] as const) {
      const { off, slip } = puddle(compound, side);
      expect(off).toBeGreaterThan(0.02);
      expect(off).toBeLessThan(1.5);
      expect(slip).toBeLessThan(0.14);
    }
  });

  it.each(['street', 'slick'] as const)('lets a handbrake slide be caught, on %s tyres', (compound) => {
    const { car, player, drive } = rig(80, compound, pad('wetAsphalt'));
    let widest = 0;
    const note = () => (widest = Math.max(widest, Math.abs(player.slip)));
    drive(0.3, { steer: 1, throttle: 0 }, note);
    drive(0.5, { steer: 1, throttle: 0, handbrake: true }, note);
    drive(0.5, { steer: -1 }, note);
    drive(2, {}, note);
    expect(widest).toBeGreaterThan(0.1);
    expect(widest).toBeLessThan(0.5);
    expect(Math.abs(player.slip)).toBeLessThan(0.03);
    expect(Math.abs(car.yawRate)).toBeLessThan(0.05);
  });

  it('leaves snow and ice as they were', () => {
    expect([GROUND.packedSnow.friction, GROUND.ice.friction, GROUND.deepSnow.friction]).toEqual([0.3, 0.11, 0.26]);
    expect(cornering('packedSnow', 'winter')).toBeCloseTo(0.425, 2);
    expect(cornering('ice', 'winter')).toBeCloseTo(0.164, 2);
  });

  it('gives opponents the wet road as it was, puddles by their share', () => {
    const out = { friction: 0, peak: 0, shape: 0, drag: 0 };
    const at = (rival: boolean) => (mixGround({ kind: 'wetAsphalt', other: 'puddle', share: 0.5 }, 'street', out, rival), out.friction);
    expect(at(true)).toBeCloseTo((0.88 + 0.62) / 2, 10);
    expect(at(false)).toBeCloseTo((0.94 + 0.85) / 2, 10);
    const { sim, session } = openSession('copperyard', 'rain');
    session.actions.enter!({ eventId: 'copperyard-dash', modeId: 'race', trackId: 'copperyard', difficultyId: 'works', condition: null, time: null });
    expect(sim.field.every((r) => r.racer.car.rival)).toBe(true);
    expect(sim.me.car.rival).toBe(false);
  });

  it('still cools tyres with its water, rain tyres too', () => {
    const heat = (kind: GroundKind) => {
      const { car, drive } = rig(150, 'rain', pad(kind));
      drive(20, {});
      return car.tyres[0]!.temperature;
    };
    expect(heat('wetAsphalt')).toBeLessThan(heat('asphalt') - 1);
  });

  it('holds opponents to the pace they had, on wet roads only', () => {
    const grip = (weather: 'clear' | 'rain') => {
      const { sim, session } = openSession('copperyard', weather);
      session.actions.enter!({ eventId: 'copperyard-dash', modeId: 'race', trackId: 'copperyard', difficultyId: 'steady', condition: null, time: null });
      return { player: sim.me.pilot.grip, theirs: sim.field[0]!.racer.pilot.grip };
    };
    const dry = grip('clear');
    const wet = grip('rain');
    expect(wet.theirs / dry.theirs).toBeCloseTo(0.88, 2);
    expect(wet.player / dry.player).toBeCloseTo(0.94, 2);
  });

  it('says on the grid that semi-slicks grip less, and only then', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    const note = (weather: 'clear' | 'rain', compound: CompoundId) => {
      const { sim, session } = openSession('copperyard', weather);
      sim.fit({ spec: H7, compound });
      session.actions.enter!({ eventId: 'copperyard-dash', modeId: 'race', trackId: 'copperyard', difficultyId: 'steady', condition: null, time: null });
      return session.view.session!.grid!.note;
    };
    expect(note('rain', 'slick')).toMatch(/Semi-slicks/);
    expect(note('clear', 'slick')).toBeUndefined();
    expect(note('rain', 'street')).toBeUndefined();
    vi.unstubAllGlobals();
  });
});
