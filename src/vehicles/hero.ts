import { Color, Group, Vector2, Vector3, type IUniform, type Matrix4, type Mesh } from 'three';
import { LAYER } from '../core/stages';
import { trackPoint } from '../core/track';
import type { AttachPoint, GameContext, PlayerState } from '../core/types';
import { defaultVehicleConfig, type VehicleConfig } from '../core/vehicleConfig';
import { PLAYER_ATTACH, PLAYER_SPECS } from '../core/vehicleSpecs';
import { BUILT_MODELS, builtModel, CAR_MODELS, carsOf, fitCar, perModel, snowAfter, tailOf, type BuiltModel, type FittedCar } from './carModels';
import { createCockpit } from './cockpit';
import { createContactShadow } from './contactShadow';
import { dentShape, LONGEST_EDGE, readyForDents } from './damage';
import { drawByView, type DrivingView } from './drivingView';
import { createDecalAtlas } from './heroDecals';
import { createHeroMaterials } from './heroMaterial';
import { standOnRoad } from './stance';

export interface Hero {
  readonly group: Group;
  /** 0 on the street, 1 in the showroom: what the paint reflects. */
  readonly studio: IUniform<number>;
  readonly carInverse: IUniform<Matrix4>;
  readonly config: VehicleConfig;
  /** How far the body sits below its factory height, metres. */
  readonly drop: number;
  /** Underglow on the showroom floor: its colour, black for none, and half the width and length of the car. */
  readonly pool: { readonly uGlow: IUniform<Color>; readonly uGlowBox: IUniform<Vector2> };
  applyConfig(config: VehicleConfig): void;
  /** Fits a car whose model has been unpacked since. */
  add(id: BuiltModel): void;
  has(id: BuiltModel): boolean;
  /** A look has been asked for whose car is still to come: the one before stays on screen. */
  readonly waiting: boolean;
  /** Makes the car on screen ready to be drawn, with `pause` between the steps. */
  prepare(pause: () => Promise<void>): Promise<void>;
  attachPoint(name: AttachPoint, out: Vector3): Vector3;
  /** Overrides the snow on the car, 0..1, for screenshots. Null lets it build up with the distance driven on snow. */
  setSnow(amount: number | null): void;
  /** Overrides PlayerState.hits, for screenshots. */
  setHits(hits: readonly number[] | null): void;
  /** `s` is the distance along the road, `seconds` the time of the simulation, `driving` whether a drive is under way. */
  update(player: PlayerState, x: number, z: number, yaw: number, s: number, time: number, seconds: number, driving?: boolean): void;
}

/**
 * The player's car. All models share one set of materials; only the chosen one is visible. `need` is asked for cars that
 * are not there yet, and resolves when they are.
 */
export function createHero(ctx: GameContext, need: (ids: readonly BuiltModel[]) => Promise<unknown> = () => Promise.resolve()): Hero {
  const group = new Group();
  group.name = 'hero';
  const atlas = createDecalAtlas();
  const materials = createHeroMaterials(ctx, atlas.texture);
  const cockpit = createCockpit(ctx, materials.uniforms);
  const road = trackPoint();
  const view: DrivingView = { driving: false, hit: false, carInverse: materials.uniforms.uCarInverse.value };
  const cars: Partial<Record<BuiltModel, FittedCar>> = {};
  const has = (id: BuiltModel) => cars[id] !== undefined;
  const add = (id: BuiltModel) => {
    if (cars[id]) return;
    const fitted = (cars[id] = fitCar(id, materials));
    fitted.group.visible = false;
    fitted.group.userData['cold'] = true;
    drawByView(fitted.group, LAYER.DETAIL_NO_REFLECT, fitted.spec, view);
    group.add(fitted.group);
  };
  for (const id of BUILT_MODELS) if (CAR_MODELS[id]) add(id);
  let car = cars.h7!;
  let attach = PLAYER_ATTACH.h7;

  // Only for the showroom: on the street, render draws the shade under every car.
  const shadows = perModel((id) => createContactShadow(ctx, PLAYER_SPECS[id]));
  group.add(...Object.values(shadows));
  for (const shadow of Object.values(shadows)) shadow.userData['cold'] = true;

  const prepared = new Set<FittedCar>();
  /**
   * Makes the light lists of a car, readies it for dents and merges what it can, once per model. Left to the next frame,
   * so that a car that is chosen and left again before it is drawn costs nothing.
   */
  function* preparing(of: FittedCar): Generator<void, void> {
    if (prepared.has(of)) return;
    prepared.add(of);
    yield* of.lightening();
    for (const node of of.group.children) {
      yield;
      readyForDents([node], of.spec, LONGEST_EDGE.near);
    }
    yield;
    of.merge();
  }

  let config = defaultVehicleConfig();
  let shapes = '';
  const pool = { uGlow: { value: new Color(0) }, uGlowBox: { value: new Vector2(1, 2.3) } };
  /** The last look asked for, while its car is being unpacked. */
  let awaited: VehicleConfig | null = null;
  const applyConfig = (next: VehicleConfig) => {
    const missing = carsOf(next).filter((id) => !has(id));
    const asked = (awaited = missing.length > 0 ? structuredClone(next) : null);
    if (asked) {
      void need(missing).then(() => {
        if (awaited !== asked) return;
        awaited = null;
        if (carsOf(asked).every(has)) applyConfig(asked);
      });
      return;
    }
    config = structuredClone(next);
    const id = builtModel(config.model);
    // Only the chosen car is in the memory of the graphics card; the one left behind gives its room back.
    if (car !== cars[id]) car.group.traverse((node) => (node as Mesh).geometry?.dispose());
    car = cars[id]!;
    attach = PLAYER_ATTACH[id];
    for (const [key, { group: body }] of Object.entries(cars) as [string, FittedCar][]) {
      body.visible = key === id;
      body.userData['cold'] = key !== id;
    }
    materials.apply(config);
    materials.uniforms.uTail.value.set(...tailOf(id));
    const [halfWidth, halfLength, front, rear, radius] = dentShape(car.spec);
    materials.uniforms.uDentBox.value.set(halfWidth, halfLength, front, rear);
    materials.uniforms.uDentMore.value.x = radius;
    cockpit.choose(id, attach.cockpit);
    atlas.draw(config);
    car.choose(config);
    pool.uGlow.value.set(config.glow);
    pool.uGlowBox.value.set(car.spec.width / 2, car.spec.length / 2);
    // Paint and lettering need no new shapes.
    const fitted = `${id} ${Object.values(config.parts).join(' ')}`;
    if (fitted !== shapes) ctx.bus.emit('scene:changed', {});
    shapes = fitted;
  };
  applyConfig(config);

  let snowSince: number | null = null;
  let snowFixed: number | null = null;
  let hitsFixed: readonly number[] | null = null;
  ctx.bus.on('game:reset', () => (snowSince = null));

  return {
    group,
    studio: materials.uniforms.uStudio,
    carInverse: materials.uniforms.uCarInverse,
    get config() {
      return config;
    },
    get drop() {
      return car.drop;
    },
    pool,
    applyConfig,
    add,
    has,
    get waiting() {
      return awaited !== null;
    },
    async prepare(pause) {
      for (const _ of preparing(car)) await pause();
    },
    attachPoint(name, out) {
      return out.fromArray(attach[name]).applyQuaternion(group.quaternion).add(group.position);
    },
    setSnow(amount) {
      snowFixed = amount;
    },
    setHits(hits) {
      hitsFixed = hits;
    },
    update(player, x, z, yaw, s, time, seconds, driving = false) {
      // Before anything of it goes to the graphics card: the shapes are still to change.
      for (const _ of preparing(car));
      const { grade, bank } = ctx.track.sample(s, road);
      standOnRoad(group, x, z, grade, bank, { yaw, pitch: player.pitch, roll: player.roll, bob: player.bob - car.drop });
      const { uStudio, uCarInverse, uZoneLight, uHits, uDentMore, uBrakeHeat, uSnow } = materials.uniforms;
      for (const [key, shadow] of Object.entries(shadows)) {
        shadow.visible = uStudio.value > 0.5 && key === builtModel(config.model);
        shadow.userData['cold'] = !shadow.visible;
        shadow.position.y = 0.012 - player.bob + car.drop;
        shadow.rotation.set(-player.pitch, 0, player.roll);
      }
      // The car itself only: render does what hangs on it, once, before it is drawn.
      group.updateWorldMatrix(false, false);
      uCarInverse.value.copy(group.matrixWorld).invert();
      cockpit.update(player, uCarInverse.value, s, seconds);
      uBrakeHeat.value = car.move(player, s, time);
      uZoneLight.value[0] = 2.6 + 5 * player.brake;
      uZoneLight.value[5] = player.reversing ? 5 : 0;
      const hits = hitsFixed ?? player.hits;
      for (let i = 0; i < 6; i++) uHits.value[i] = hits?.[i] ?? 0;
      uDentMore.value.y = Math.max(...uHits.value);
      view.driving = driving && uStudio.value < 0.5;
      view.hit = uDentMore.value.y > 0;
      car.loosen(uHits.value, player.speed, time);
      // A pure function of the distance since the start, so a stepped frame looks like a live one.
      if (snowSince === null || s < snowSince) snowSince = s;
      uSnow.value = snowFixed ?? (ctx.track.map === 'snow' ? snowAfter(s - snowSince) : 0);
    },
  };
}
