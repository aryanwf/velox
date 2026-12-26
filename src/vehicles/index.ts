import { lerpState, type GameContext, type VehiclesModule } from '../core/types';
import { parseVehicleConfig } from '../core/vehicleConfig';
import { createFlyers } from './flyers';
import { createGarage } from './garage';
import { createHero } from './hero';
import { createTraffic } from './traffic';

const MAX_TRAFFIC = 64;

export function createVehicles(ctx: GameContext): VehiclesModule {
  const hero = createHero(ctx);
  ctx.scene.add(hero.group);
  const updateTraffic = createTraffic(ctx, MAX_TRAFFIC);

  const updateFlyers = createFlyers(ctx);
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

  return {
    hero: hero.group,
    get config() {
      return hero.config;
    },
    applyConfig: hero.applyConfig,
    attachPoint: hero.attachPoint,
    garage,
    update(frame) {
      const { player } = frame.sim;
      const { s, x, yaw } = lerpState(player, frame.alpha);
      hero.update(player, x, ctx.space.toZ(s), yaw, s);
      updateTraffic(frame);
      updateFlyers(frame);
      garage.pose(hero.group);
    },
  };
}
