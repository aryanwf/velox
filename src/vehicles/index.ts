import { lerpState, type GameContext, type OncomingVehicle, type ParkedVehicle, type RivalState, type VehiclesModule } from '../core/types';
import { defaultVehicleConfig, parseVehicleConfig, VEHICLE_MODELS, type VehicleModelId } from '../core/vehicleConfig';
import { createGarage } from './garage';
import { BUILT_MODELS, builtModel, fetchCar, loadCar, type BuiltModel } from './carModels';
import { createHero } from './hero';
import { createRivals } from './rivals';
import { createTraffic } from './traffic';

const MAX_TRAFFIC = 64;
const SNOW_CARS: ReadonlySet<BuiltModel> = new Set<BuiltModel>(['hatch', 'rally']);
const isPolice = ({ kind }: RivalState) => kind === 'police';

/** For screenshots, the address may name the car: ?car=hatch. */
const askedCar = () => VEHICLE_MODELS.find((id) => id === new URLSearchParams(location.search).get('car'));

/** Starts the download of the player's car, which goes on while the world is being built. */
export function preloadCar(saved: VehicleModelId): void {
  // createVehicles reports a failure.
  fetchCar(builtModel(askedCar() ?? saved)).catch(() => {});
}

/** Needs only the player's car. The others follow with loadRest(), or when something asks for them. */
export async function createVehicles(ctx: GameContext, saved: VehicleModelId): Promise<VehiclesModule> {
  const first = builtModel(askedCar() ?? saved);
  const firstModel = await loadCar(first);
  const failed = new Set<BuiltModel>();
  const add = async (id: BuiltModel) => {
    try {
      const loaded = await loadCar(id);
      rivals.addModel(id, loaded);
      hero.addModel(id, loaded);
      failed.delete(id);
    } catch (error) {
      failed.add(id);
      console.warn(error);
    }
  };
  const rivals = createRivals(ctx, first, firstModel);
  const hero = createHero(ctx, first, firstModel, (id) => void add(id));
  /** Set by update(): unpacking a car takes a moment, which nobody notices in a menu. */
  let driving = false;
  ctx.scene.add(hero.group);
  const updateTraffic = createTraffic(ctx, MAX_TRAFFIC);

  const garage = createGarage(ctx, hero.studio, hero.carInverse);
  // For screenshots: ?garage=yaw,pitch,distance&car=hatch&parts=rims:mesh,tyres:rally&snow=0.8
  const query = new URLSearchParams(location.search);
  const model = askedCar();
  if (model) hero.applyConfig(defaultVehicleConfig(model));
  const snow = query.get('snow');
  if (snow) hero.setSnow(Math.min(1, Math.max(0, Number(snow) || 0)));
  const parts = query.get('parts');
  if (parts) hero.applyConfig(parseVehicleConfig({ ...hero.config, parts: Object.fromEntries(parts.split(',').map((p) => p.split(':'))) }));
  const view = query.get('garage')?.split(',').map(Number);
  if (view) {
    garage.enter();
    if (view.length === 3 && view.every(Number.isFinite)) garage.orbit(view[0]!, view[1]!, view[2]!);
  }
  let parked: readonly ParkedVehicle[] = [];
  let oncoming: readonly OncomingVehicle[] = [];

  const missing = (rival: RivalState): BuiltModel | null => {
    const id = builtModel(rival.config.model);
    return isPolice(rival) || rivals.has(id) || failed.has(id) ? null : id;
  };

  return {
    hero: hero.group,
    waitingFor(sim) {
      let waiting = false;
      for (const rival of sim.rivals) {
        const id = missing(rival);
        if (!id) continue;
        waiting = true;
        void add(id);
      }
      return waiting;
    },
    async loadRest() {
      // Hatches and saloons race on snow.
      const order = [...BUILT_MODELS].sort((a, b) => (ctx.track.map === 'snow' ? Number(SNOW_CARS.has(b)) - Number(SNOW_CARS.has(a)) : 0));
      for (const id of order) {
        if (hero.has(id)) continue;
        await fetchCar(id).catch(() => {});
        while (driving) await new Promise((resolve) => setTimeout(resolve, 500));
        // Between two pictures, when the browser has nothing else to do.
        await new Promise((resolve) => requestIdleCallback(resolve, { timeout: 2000 }));
        await add(id);
      }
    },
    get config() {
      return hero.config;
    },
    applyConfig: hero.applyConfig,
    attachPoint: hero.attachPoint,
    garage,
    setParked(vehicles) {
      parked = vehicles;
    },
    setOncoming(vehicles) {
      oncoming = vehicles;
    },
    update(frame) {
      const { player } = frame.sim;
      driving = frame.sim.mode === 'playing';
      const { s, x, yaw } = lerpState(player, frame.alpha);
      hero.update(player, x, ctx.space.toZ(s), yaw, s, frame.time);
      updateTraffic(frame, parked, oncoming);
      // Patrol cars are drawn with the traffic, which has their model.
      const others = frame.sim.rivals;
      rivals.update(others.some(isPolice) ? { ...frame, sim: { ...frame.sim, rivals: others.filter((r) => !isPolice(r)) } } : frame);
      garage.pose(hero.group);
    },
  };
}
