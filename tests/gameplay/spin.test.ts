import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { DEFAULT_ASSISTS } from '../../src/game/car/aids';
import { Car, FEWER_SUBSTEPS, type Surface } from '../../src/game/car/car';
import { hitBarriers } from '../../src/game/contact';
import { neutral } from '../../src/game/controls';
import { createPlayerState } from '../../src/game/racer';
import { pad } from '../../src/game/surface';

/** 180 km/h. */
const SPEED = 50;
const WALL = 6;

/** The fastest the car gets in five seconds with nobody touching the pedals, so that it can only lose speed. */
function coast(surface: Surface, substeps: number, start: { yaw?: number; yawRate?: number; x?: number; vx?: number }): number {
  const player = createPlayerState();
  Object.assign(player, { speed: SPEED, x: start.x ?? 0, yaw: start.yaw ?? 0 });
  const car = new Car(player);
  car.substeps = substeps;
  car.reset();
  car.vx = start.vx ?? 0;
  car.yawRate = start.yawRate ?? 0;
  let most = 0;
  for (let i = 0; i < 5 / SIM_DT; i++) {
    car.step(SIM_DT, neutral(), DEFAULT_ASSISTS, surface);
    if (surface.barrier) hitBarriers(car, (s, side) => surface.barrier!(s, side));
    most = Math.max(most, Math.hypot(player.speed, car.vx));
  }
  return most;
}

describe('a car sent spinning', () => {
  const walled: Surface = { ...pad(), barrier: (_s, side) => side * WALL };

  it.each([FEWER_SUBSTEPS, 4])('gains no speed from the spin, at %i substeps', (substeps) => {
    expect(coast(pad(), substeps, { yawRate: -28 })).toBeLessThan(SPEED * 1.01);
  });

  it.each([FEWER_SUBSTEPS, 4])('stays in one piece after hitting a wall sideways, at %i substeps', (substeps) => {
    for (let yaw = -1.6; yaw < -0.2; yaw += 0.1) {
      for (const vx of [3, 6, 10]) {
        const most = coast(walled, substeps, { x: 3.5, yaw, vx });
        expect(most, `yaw ${yaw.toFixed(1)}, ${vx} m/s towards the wall`).toBeLessThan(Math.hypot(SPEED, vx) * 1.02);
      }
    }
  });
});
