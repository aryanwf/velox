import { forgetFiles } from '../core/download';
import { lerpState, type GameContext, type OncomingVehicle, type ParkedVehicle, type RivalState, type VehiclesModule } from '../core/types';
import { defaultVehicleConfig, parseVehicleConfig, VEHICLE_MODELS } from '../core/vehicleConfig';
import { PLAYER_ATTACH } from '../core/vehicleSpecs';
import { createGarage } from './garage';
import { BUILT_MODELS, builtModel, CAR_MODELS, carsOf, loadCar, type BuiltModel } from './carModels';
import { createHero } from './hero';
import { createRivals } from './rivals';
import { createTraffic } from './traffic';

const MAX_TRAFFIC = 64;
const isPolice = ({ kind }: RivalState) => kind === 'police';

/**
 * Cars are unpacked and built as they are asked for, and the rest by unpackRest(). `pause` is awaited between the parts
 * of the work here.
 */
export async function createVehicles(ctx: GameContext, pause: () => Promise<void>): Promise<VehiclesModule> {
  // First: the player's car takes its parts out of the model.
  const updateRivals = createRivals(ctx, CAR_MODELS);
  const building = new Map<BuiltModel, Promise<void>>();
  /** Cars that could not be built: nothing waits for them. */
  const failed = new Set<BuiltModel>();
  // A hidden tab has nothing to draw in between, and its timers are slow.
  const turn = () => (document.hidden ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve)));
  const build = (id: BuiltModel): Promise<void> => {
    let job = building.get(id);
    if (!job) {
      job = (async () => {
        await loadCar(id);
        for (const _ of updateRivals.adding(id)) await turn();
        hero.add(id);
      })().catch((error: unknown) => {
        failed.add(id);
        console.error(error);
        // A kept file may be the reason, so the next visit downloads them again, as after a start that failed.
        if (navigator.onLine) void forgetFiles();
      });
      building.set(id, job);
    }
    return job;
  };
  const need = (ids: readonly BuiltModel[]) => Promise.all(ids.filter((id) => !hero.has(id)).map(build));
  const hero = createHero(ctx, need);
  ctx.scene.add(hero.group);
  await pause();
  const updateTraffic = await createTraffic(ctx, MAX_TRAFFIC, pause);
  /** A car of the field is not there yet. */
  let missing = false;

  const garage = createGarage(ctx, hero.studio, hero.carInverse, hero.pool, () => ({ eye: PLAYER_ATTACH[builtModel(hero.config.model)].cockpit, drop: hero.drop }));
  // For screenshots: ?garage=yaw,pitch,distance&car=hatch&parts=rims:mesh,tyres:rally&snow=0.8&hits=1,0.5,0,0,0,0
  const query = new URLSearchParams(location.search);
  const model = VEHICLE_MODELS.find((id) => id === query.get('car'));
  if (model) {
    await need([builtModel(model)]);
    hero.applyConfig(defaultVehicleConfig(model));
  }
  const snow = query.get('snow');
  if (snow) hero.setSnow(Math.min(1, Math.max(0, Number(snow) || 0)));
  const hits = query.get('hits');
  if (hits) hero.setHits(hits.split(',').map((v) => Math.min(1, Math.max(0, Number(v) || 0))));
  const parts = query.get('parts');
  if (parts) {
    const config = parseVehicleConfig({ ...hero.config, parts: Object.fromEntries(parts.split(',').map((p) => p.split(':'))) });
    await need(carsOf(config));
    hero.applyConfig(config);
  }
  const view = query.get('garage')?.split(',').map(Number);
  if (view) {
    garage.enter();
    if (view.length === 3 && view.every(Number.isFinite)) garage.orbit(view[0]!, view[1]!, view[2]!);
  }
  let parked: readonly ParkedVehicle[] = [];
  let oncoming: readonly OncomingVehicle[] = [];

  return {
    hero: hero.group,
    get config() {
      return hero.config;
    },
    applyConfig: hero.applyConfig,
    get loading() {
      return hero.waiting || missing;
    },
    async ready(rivals = []) {
      const wanted = rivals.filter((rival) => !isPolice(rival)).flatMap((rival) => carsOf(rival.config));
      const waited = hero.waiting || wanted.some((id) => !hero.has(id));
      need(wanted);
      // Those that the player's car has asked for are among them.
      await Promise.all(building.values());
      return waited;
    },
    prepare: hero.prepare,
    async unpackRest(spare) {
      for (const id of BUILT_MODELS) {
        if (hero.has(id)) continue;
        await spare();
        await build(id);
      }
    },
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
      const { s, x, yaw } = lerpState(player, frame.alpha);
      hero.update(player, x, ctx.space.toZ(s), yaw, s, frame.time, frame.sim.time, frame.sim.mode === 'playing');
      updateTraffic(frame, parked, oncoming);
      // Patrol cars are drawn with the traffic, which has their model.
      const { rivals } = frame.sim;
      missing = false;
      for (const rival of rivals) {
        if (isPolice(rival) || updateRivals.ready(rival.config)) continue;
        const cars = carsOf(rival.config);
        missing ||= !cars.some((id) => failed.has(id));
        void need(cars);
      }
      updateRivals(rivals.some(isPolice) ? { ...frame, sim: { ...frame.sim, rivals: rivals.filter((r) => !isPolice(r)) } } : frame, hero.config.model);
      garage.pose(hero.group);
    },
  };
}
