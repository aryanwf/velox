import { Color, Group, Vector3, type IUniform, type Matrix4, type Object3D } from 'three';
import { trackPoint } from '../core/track';
import type { AttachPoint, GameContext, PlayerState } from '../core/types';
import { defaultVehicleConfig, type VehicleConfig } from '../core/vehicleConfig';
import { PLAYER_ATTACH } from '../core/vehicleSpecs';
import { builtModel, fitCar, snowAfter, tailOf, type BuiltModel, type FittedCar } from './carModels';
import { createContactShadow } from './contactShadow';
import { createDecalAtlas } from './heroDecals';
import { createHeroMaterials } from './heroMaterial';
import { standOnRoad } from './stance';

export interface Hero {
  readonly group: Group;
  /** 0 on the street, 1 in the showroom: what the paint reflects. */
  readonly studio: IUniform<number>;
  readonly carInverse: IUniform<Matrix4>;
  readonly config: VehicleConfig;
  /** While the model of another car is still missing, the car shown stays as it is. */
  applyConfig(config: VehicleConfig): void;
  has(id: BuiltModel): boolean;
  /** Adds a loaded model, and shows it if it was asked for. */
  addModel(id: BuiltModel, model: Object3D): void;
  attachPoint(name: AttachPoint, out: Vector3): Vector3;
  /** Overrides the snow on the car, 0..1, for screenshots. Null lets it build up with the distance driven on snow. */
  setSnow(amount: number | null): void;
  /** `s` is the distance along the road. */
  update(player: PlayerState, x: number, z: number, yaw: number, s: number, time: number): void;
}

/** The player's car. All models share one set of materials; only the chosen one is visible. `request` is asked for models that are missing. */
export function createHero(ctx: GameContext, first: BuiltModel, model: Object3D, request: (id: BuiltModel) => void): Hero {
  const group = new Group();
  group.name = 'hero';
  const atlas = createDecalAtlas();
  const materials = createHeroMaterials(ctx, atlas.texture);
  const road = trackPoint();
  const cars: Partial<Record<BuiltModel, FittedCar>> = {};
  const shadows: Partial<Record<BuiltModel, Object3D>> = {};
  const fit = (id: BuiltModel, from: Object3D): FittedCar => {
    const fitted = fitCar(id, from, materials);
    fitted.group.visible = false;
    // Only for the showroom: on the street, render draws the shade under every car.
    const shadow = createContactShadow(ctx, fitted.spec);
    shadow.visible = false;
    group.add(fitted.group, shadow);
    cars[id] = fitted;
    shadows[id] = shadow;
    return fitted;
  };
  let car = fit(first, model);
  let attach = PLAYER_ATTACH[first];

  // Red light on the road and on whatever is behind, only while braking.
  const wash = ctx.lights.add({
    kind: 'vehicle', position: new Vector3(), color: new Color(), intensity: 0, range: 14, volumetric: 0, priority: 50, enabled: true,
  });

  let config = defaultVehicleConfig(first);
  /** Asked for, but its model is on the way. */
  let waiting: VehicleConfig | null = null;
  const applyConfig = (next: VehicleConfig) => {
    const id = builtModel(next.model);
    const fitted = cars[id];
    if (!fitted) {
      waiting = structuredClone(next);
      request(id);
      return;
    }
    waiting = null;
    config = structuredClone(next);
    car = fitted;
    attach = PLAYER_ATTACH[id];
    for (const [key, { group: body }] of Object.entries(cars)) body.visible = key === id;
    materials.apply(config);
    materials.uniforms.uTail.value.set(...tailOf(attach));
    atlas.draw(config);
    wash.color.set(config.lights);
    car.choose(config);
  };
  applyConfig(config);

  let snowSince: number | null = null;
  let snowFixed: number | null = null;
  ctx.bus.on('game:reset', () => (snowSince = null));

  return {
    group,
    studio: materials.uniforms.uStudio,
    carInverse: materials.uniforms.uCarInverse,
    get config() {
      return config;
    },
    applyConfig,
    has: (id) => cars[id] !== undefined,
    addModel(id, loaded) {
      if (!cars[id]) fit(id, loaded);
      if (waiting && builtModel(waiting.model) === id) applyConfig(waiting);
    },
    attachPoint(name, out) {
      return out.fromArray(attach[name]).applyQuaternion(group.quaternion).add(group.position);
    },
    setSnow(amount) {
      snowFixed = amount;
    },
    update(player, x, z, yaw, s, time) {
      const { grade, bank } = ctx.track.sample(s, road);
      standOnRoad(group, x, z, grade, bank, { yaw, pitch: player.pitch, roll: player.roll, bob: player.bob });
      const { uStudio, uCarInverse, uZoneLight, uDamage, uBrakeHeat, uSnow } = materials.uniforms;
      for (const [key, shadow] of Object.entries(shadows)) {
        shadow.visible = uStudio.value > 0.5 && cars[key as BuiltModel] === car;
        shadow.position.y = 0.012 - player.bob;
        shadow.rotation.set(-player.pitch, 0, player.roll);
      }
      group.updateMatrixWorld();
      uCarInverse.value.copy(group.matrixWorld).invert();
      uBrakeHeat.value = car.move(player, s, time);
      uZoneLight.value[0] = 2.6 + 5 * player.brake;
      uZoneLight.value[5] = player.reversing ? 5 : 0;
      uDamage.value = player.damage;
      // A pure function of the distance since the start, so a stepped frame looks like a live one.
      if (snowSince === null || s < snowSince) snowSince = s;
      uSnow.value = snowFixed ?? (ctx.track.map === 'snow' ? snowAfter(s - snowSince) : 0);
      wash.intensity = 9 * player.brake;
      wash.position.set(x, group.position.y + attach.tail_R[1], z + attach.tail_R[2] + 0.85);
    },
  };
}
