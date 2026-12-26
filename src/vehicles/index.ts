import { lerpState, type GameContext, type ParkedVehicle, type VehiclesModule } from '../core/types';
import { createGarage } from './garage';
import { createHero } from './hero';
import { createTraffic } from './traffic';

const MAX_TRAFFIC = 64;

export function createVehicles(ctx: GameContext): VehiclesModule {
  const hero = createHero(ctx);
  ctx.scene.add(hero.group);
  const updateTraffic = createTraffic(ctx, MAX_TRAFFIC);

  let parked: readonly ParkedVehicle[] = [];
  const garage = createGarage(ctx, hero.studio);
  // For screenshots: ?garage=yaw,pitch,distance
  const view = new URLSearchParams(location.search).get('garage')?.split(',').map(Number);
  if (view) {
    garage.enter();
    if (view.length === 3 && view.every(Number.isFinite)) garage.orbit(view[0]!, view[1]!, view[2]!);
  }

  return {
    hero: hero.group,
    get config() {
      return hero.config;
    },
    applyConfig: hero.applyConfig,
    attachPoint: hero.attachPoint,
    setParked(vehicles) {
      parked = vehicles;
    },
    garage,
    update(frame) {
      const { player } = frame.sim;
      const { s, x, yaw } = lerpState(player, frame.alpha);
      hero.update(player, x, ctx.space.toZ(s), yaw);
      updateTraffic(frame, parked);
      garage.pose(hero.group, frame.time);
    },
  };
}
