import { lerpState, type GameContext, type ParkedVehicle, type VehiclesModule } from '../core/types';
import { createFlyers } from './flyers';
import { createHero } from './hero';
import { createTraffic } from './traffic';
import { createTrafficMaterials } from './trafficMaterial';

const MAX_TRAFFIC = 64;

export function createVehicles(ctx: GameContext): VehiclesModule {
  const hero = createHero(ctx);
  ctx.scene.add(hero.group);
  const trafficMaterials = createTrafficMaterials(ctx);
  const updateTraffic = createTraffic(ctx, trafficMaterials, MAX_TRAFFIC);
  const updateFlyers = ctx.track.map === 'city' ? createFlyers(ctx, trafficMaterials) : null;

  let parked: readonly ParkedVehicle[] = [];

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
    garage: null,
    update(frame) {
      const { player } = frame.sim;
      const { s, x, yaw } = lerpState(player, frame.alpha);
      hero.update(player, x, ctx.space.toZ(s), yaw);
      updateTraffic(frame, parked);
      updateFlyers?.(frame);
    },
  };
}
