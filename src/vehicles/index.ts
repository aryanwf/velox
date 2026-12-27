import { lerpState, type GameContext, type ParkedVehicle, type VehiclesModule } from '../core/types';
import { parseVehicleConfig } from '../core/vehicleConfig';
import { createFlyers } from './flyers';
import { createGarage } from './garage';
import { createHero, heroModel } from './hero';
import { createRivals } from './rivals';
import { createTraffic } from './traffic';
import { createTrafficMaterials } from './trafficMaterial';

const MAX_TRAFFIC = 64;

export function createVehicles(ctx: GameContext): VehiclesModule {
  // First: the player's car takes its parts out of the model.
  const updateRivals = createRivals(ctx, heroModel);
  const hero = createHero(ctx);
  ctx.scene.add(hero.group);
  const trafficMaterials = createTrafficMaterials(ctx);
  const updateTraffic = createTraffic(ctx, trafficMaterials, MAX_TRAFFIC);
  const updateFlyers = ctx.track.map === 'city' ? createFlyers(ctx, trafficMaterials) : null;

  const garage = createGarage(ctx, hero.studio, hero.carInverse);
  // For screenshots: ?garage=yaw,pitch,distance&parts=spoiler:gt,hood:scoop
  const query = new URLSearchParams(location.search);
  const parts = query.get('parts');
  if (parts) hero.applyConfig(parseVehicleConfig({ ...hero.config, parts: Object.fromEntries(parts.split(',').map((p) => p.split(':'))) }));
  const view = query.get('garage')?.split(',').map(Number);
  if (view) {
    garage.enter();
    if (view.length === 3 && view.every(Number.isFinite)) garage.orbit(view[0]!, view[1]!, view[2]!);
  }
  let parked: readonly ParkedVehicle[] = [];

  return {
    hero: hero.group,
    get config() {
      return hero.config;
    },
    applyConfig: hero.applyConfig,
    attachPoint: hero.attachPoint,
    garage,
    setParked(vehicles) {
      parked = vehicles;
    },
    update(frame) {
      const { player } = frame.sim;
      const { s, x, yaw } = lerpState(player, frame.alpha);
      hero.update(player, x, ctx.space.toZ(s), yaw, s);
      updateTraffic(frame, parked);
      updateRivals(frame);
      updateFlyers?.(frame);
      garage.pose(hero.group);
    },
  };
}
