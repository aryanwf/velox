import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { DEFAULT_ASSISTS, type AssistLevels } from '../../src/game/car/aids';
import { settledTurn } from '../../src/game/car/settle';
import { collide, type Body } from '../../src/game/contact';
import { neutral } from '../../src/game/controls';
import { Simulation } from '../../src/game/simulation';

const DEG = 180 / Math.PI;

const body = (s: number, x: number, speed: number, extra: Partial<Body> = {}): Body => ({
  s, x, yaw: 0, speed, vx: 0, yawRate: 0, mass: 1420, inertia: 2400, halfLength: 2.3, halfWidth: 1, ...extra,
});

/** The front right corner of the first clips the rear left corner of the second. */
const clip = (soft?: number) => {
  const a = body(0, 0, 40, soft === undefined ? {} : { soft });
  const b = body(4.4, 1.5, 25);
  expect(collide(a, b)).not.toBeNull();
  return { a, b };
};

/**
 * The player runs into a traffic car with the nose's right corner, at `kmh`, and then does what most people would: eases
 * off while the car is sideways and taps the keys to point down the road again.
 */
function crash(kmh: number, type: string, other: number, assists: AssistLevels = DEFAULT_ASSISTS) {
  const sim = new Simulation(1, new EventBus());
  const speed = kmh / 3.6;
  sim.reset(1, { s: 0, x: 0, speed, traffic: 1 });
  sim.mode = 'playing';
  sim.assists = assists;
  const car = sim.traffic[0]!;
  car.type = TRAFFIC_SPECS.findIndex((v) => v.name === type);
  car.place(sim.player.s + sim.dynamics.halfLength + car.halfLength + 0.5, sim.dynamics.halfWidth + car.halfWidth - 0.45, other);
  const input = neutral();
  input.digital = true;
  let hitAt = Infinity;
  let worst = 0;
  let crooked = 0;
  for (let i = 0; i < 5 / SIM_DT; i++) {
    const time = i * SIM_DT;
    const off = sim.player.yaw + 0.25 * sim.dynamics.yawRate;
    input.steer = time - hitAt > 0.25 && Math.abs(off) > 0.05 ? Math.sign(off) : 0;
    input.throttle = Math.abs(sim.player.yaw) > 0.2 ? 0 : 0.7;
    sim.step(SIM_DT, input, false);
    if (hitAt === Infinity && sim.player.damage + car.damage > 0) hitAt = time;
    worst = Math.max(worst, Math.abs(sim.player.yaw) * DEG);
    if (Math.abs(sim.player.yaw) * DEG > 6) crooked = time - hitAt;
  }
  expect(hitAt).toBeLessThan(1);
  return { worst, crooked, sim };
}

describe('a hit from another car on the player', () => {
  it('turns the player less, and the other car no more than before', () => {
    const hard = clip();
    const soft = clip(1);
    expect(Math.abs(soft.a.yawRate)).toBeLessThan(0.75 * Math.abs(hard.a.yawRate));
    expect(Math.abs(soft.b.yawRate)).toBeLessThanOrEqual(Math.abs(hard.b.yawRate));
    expect(soft.b.speed - 25).toBeLessThan(hard.b.speed - 25);
    expect(Math.abs(soft.b.vx)).toBeLessThanOrEqual(Math.abs(hard.b.vx));
    // What one loses the other gains: nothing is made up for the player.
    expect(soft.a.speed + soft.b.speed).toBeCloseTo(65, 6);
    expect(soft.a.vx + soft.b.vx).toBeCloseTo(0, 6);
  });

  it('turns the player as before where that brings the nose back to the road', () => {
    const into = (soft: number) => {
      const a = body(0, 0, 50, { yaw: -0.2, vx: 10, soft });
      expect(collide(a, body(1.6, 2.4, 50))).not.toBeNull();
      return a.yawRate;
    };
    expect(into(1)).toBeGreaterThan(0);
    expect(into(1)).toBeGreaterThan(0.9 * into(0));
  });

  it('can be caught after clipping a car or a lorry at speed', () => {
    for (const [kmh, type, other, most, within] of [
      [120, 'sedan', 20, 20, 1],
      [200, 'sedan', 27, 45, 2],
      [120, 'truck', 20, 30, 2],
      [200, 'truck', 27, 75, 2.5],
    ] as const) {
      const { worst, crooked } = crash(kmh, type, other);
      expect(worst, `${kmh} km/h, ${type}`).toBeLessThan(most);
      expect(crooked, `${kmh} km/h, ${type}`).toBeLessThan(within);
    }
  });

  it('is still a crash: a standing lorry stops the car', () => {
    const sim = new Simulation(1, new EventBus());
    sim.reset(1, { s: 0, x: 0, speed: 30, traffic: 1 });
    sim.mode = 'playing';
    const lorry = sim.traffic[0]!;
    lorry.type = TRAFFIC_SPECS.findIndex((v) => v.name === 'truck');
    lorry.place(sim.player.s + sim.dynamics.halfLength + lorry.halfLength + 0.5, 0, 0);
    for (let i = 0; i < 0.5 / SIM_DT; i++) sim.step(SIM_DT, neutral(), false);
    expect(sim.crashes).toBe(1);
    expect(sim.player.speed).toBeLessThan(12);
  });

  it('keeps more of its force where the steering is left to the driver', () => {
    const full = crash(200, 'sedan', 27);
    const left = crash(200, 'sedan', 27, { ...DEFAULT_ASSISTS, steering: 'simulation' });
    expect(full.sim.dynamics.soft).toBe(1);
    expect(left.sim.dynamics.soft).toBe(0.5);
    expect(left.worst).toBeGreaterThan(full.worst);
  });

  it('treats opponents as hard as ever', () => {
    const sim = new Simulation(1, new EventBus());
    sim.reset(1, { s: 0, x: 0, speed: 0, traffic: 0 });
    const { car } = sim.addRival({ name: '', kind: 'racer', style: { pace: 30, caution: 1, skill: 0.5 } }, 20, 0, 0).racer;
    car.jarred();
    expect(car.soft).toBe(0);
    expect(car.settling).toBe(0);
  });
});

describe('a car finding its feet', () => {
  const after = (yawRate: number, yaw: number, left = 1.5) => settledTurn(yawRate, SIM_DT, left, 1, yaw, 40, 0, 0, 1);

  it('loses rotation that nobody asks for', () => {
    expect(after(2, 0)).toBeLessThan(2);
    expect(after(-2, -0.3)).toBeGreaterThan(-2);
  });

  it('may still be steered, and turned back towards the road', () => {
    expect(after(0.08, 0)).toBe(0.08);
    expect(after(1, -0.3)).toBe(1);
  });

  it('lets go at the end', () => {
    expect(2 - after(2, 0, 0.05)).toBeLessThan(0.2 * (2 - after(2, 0)));
  });
});
