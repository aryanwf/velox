import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DynamicDrawUsage,
  Euler,
  FloatType,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { drawCarsInView, RoadView } from '../core/inView';
import { LAYER } from '../core/stages';
import { lerpState, type FrameInfo, type GameContext, type RivalState } from '../core/types';
import { defaultVehicleConfig, KIT_DESIGNS, KIT_SLOTS, RIDE_DROP, SPOILER_DESIGNS, type PartSelection, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';
import { PLAYER_SPECS } from '../core/vehicleSpecs';
import { kitShape } from './bodyKit';
import { BUILT_MODELS, builtModel, carsOf, flapLift, flapSwing, flapPlace, perModel, snowAfter, tailOf, wheelRise, type BuiltModel } from './carModels';
import { dentShape, LONGEST_EDGE, readyForDents, showDents } from './damage';
import { drawDecals } from './heroDecals';
import { plain } from './plainGeometry';
import { shadeOf } from './spoilerFits';
import { spoilerShape } from './spoilers';
import { CABIN_ENDS, createRivalMaterials, FLEET, kitZone, liveryIndex, paintZones, spoilerZone, tinted, type RivalMaterials } from './heroMaterial';
import { TrackedAttribute } from './trackedAttribute';
import { createWheelShapes, factoryWheels, wheelKey, wheelSet, type End, type WheelSet } from './wheelShapes';

/** Tiles in the shared lettering atlas, and so the largest grid. */
const COLUMNS = 4;
const ROWS = 2;
const TILE = 512;
export const MAX_RIVALS = COLUMNS * ROWS;

/** Metres: the middle version up to here, the far one beyond. */
const NEAR = 20;
/** Metres that nothing of a car reaches beyond, from the point on the road under its middle. */
export const RIVAL_REACH = 5;

/** Meshes of the model that move with a wheel; the rest is one piece. */
const WHEEL = /^(rims|tyres|disc|caliper|flap)_(?:[a-z]+_)?([FR])$/;
type Level = 'mid' | 'far';

/** The slots that give a car's body a shape of its own. */
const SHAPING = ['spoiler', ...KIT_SLOTS] as const;

/**
 * The stock body parts, brake calipers and mud flaps of one level, sorted into what is drawn together. For another body
 * than the factory's, with `other` parts, only what differs for it is returned: body and lettering.
 */
function pieces(id: BuiltModel, model: Object3D, level: Level, other?: PartSelection) {
  const spoiler = other?.spoiler ?? 'stock';
  const design = SPOILER_DESIGNS.find((built) => built === spoiler);
  const sorted: Record<string, BufferGeometry[]> = {};
  const added = design ? [spoilerShape(id, design, `${level}_`)] : [];
  for (const slot of KIT_SLOTS) {
    const kit = KIT_DESIGNS.find((built) => built === other?.[slot]);
    if (kit) added.push(kitShape(id, kit, `${level}_`));
  }
  if (added.length > 0) sorted['body'] = added.map((shape) => shape.clone());
  for (const node of model.children) {
    if (!(node instanceof Mesh) || !node.name.startsWith(`${level}_`)) continue;
    const name = node.name.slice(level.length + 1);
    const wheel = WHEEL.exec(name);
    // Rims, tyres and discs turn as one, and are put together for each choice of wheels.
    if (wheel && wheel[1] !== 'caliper' && wheel[1] !== 'flap') continue;
    const [, slot, option] = /^(?:decal_)?(spoiler|hood|frontBumper|rearBumper|sideSkirts)_([a-z]+)/.exec(name) ?? [];
    if (option && option !== 'stock') continue;
    const key = wheel ? `${wheel[1]}${wheel[2]}` : name === 'glass' ? 'glass' : name.startsWith('decal') ? 'decals' : 'body';
    if (other && ((slot === 'spoiler' && spoiler !== 'stock') || (key !== 'body' && key !== 'decals'))) continue;
    (sorted[key] ??= []).push(plain(node));
  }
  return Object.fromEntries(Object.entries(sorted).map(([key, list]) => [key, mergeGeometries(list) as BufferGeometry]));
}

const STILL = [0, 0, 0] as const;
const NO_WHEEL = [0, 0, 0, 0] as const;
/** The cars as sold, only to be read: a new copy of each in every frame was garbage. */
const AS_SOLD = perModel((id) => defaultVehicleConfig(id));
const USUAL_MODEL = defaultVehicleConfig().model;
const FLAPS = perModel((id) => PLAYER_SPECS[id].wheels.map(({ position, radius }) => flapPlace(position, radius)));
/** Written anew for every car and wheel of every frame: a batch copies what it is given. */
const HUB: [number, number, number, number] = [0, 0, 0, 0];
const TURN: [number, number, number] = [0, 0, 0];
const SWING: [number, number, number] = [0, 0, 0];
const AT = { s: 0, x: 0, yaw: 0 };

function hubAt(x: number, y: number, z: number, w: number): typeof HUB {
  HUB[0] = x;
  HUB[1] = y;
  HUB[2] = z;
  HUB[3] = w;
  return HUB;
}

/** An instanced mesh plus what each instance tells the shader: which car it is, and where its wheel is. */
class Batch {
  readonly mesh: InstancedMesh;
  private readonly matrices: TrackedAttribute;
  private readonly car: TrackedAttribute;
  private readonly hub: TrackedAttribute;
  private readonly turn: TrackedAttribute;
  /** The cars in it, one bit each. */
  private cars = 0;

  constructor(geometry: BufferGeometry, material: Material, max: number, name: string, view: RoadView) {
    // Its own attributes, so the same geometry can serve the picture and the mirror with different counts.
    const own = new BufferGeometry();
    for (const [key, value] of Object.entries(geometry.attributes)) own.setAttribute(key, value);
    own.setIndex(geometry.index);
    const add = (key: string, size: number) => {
      const attribute = new InstancedBufferAttribute(new Float32Array(max * size), size).setUsage(DynamicDrawUsage);
      own.setAttribute(key, attribute);
      return new TrackedAttribute(attribute);
    };
    this.car = add('aCar', 1);
    this.hub = add('aHub', 4);
    this.turn = add('aTurn', 3);
    this.mesh = new InstancedMesh(own, material, max);
    this.matrices = new TrackedAttribute(this.mesh.instanceMatrix.setUsage(DynamicDrawUsage));
    this.mesh.frustumCulled = false;
    this.mesh.name = name;
    this.mesh.count = 0;
    drawCarsInView(this.mesh, view, RIVAL_REACH);
  }

  add(car: number, matrix: Matrix4, hub: readonly number[], turn: readonly number[]): void {
    const i = this.mesh.count++;
    this.cars = (i === 0 ? 0 : this.cars) | (1 << car);
    this.matrices.copy(i * 16, matrix.elements);
    this.car.set(i, car);
    this.hub.copy(i * 4, hub);
    this.turn.copy(i * 3, turn);
  }

  /** `hurt` has the bit of every car that was hit. One of them in the batch, and all of it is drawn split. */
  finish(hurt: number): void {
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.count === 0) return;
    showDents(this.mesh.geometry, (this.cars & hurt) !== 0);
    this.matrices.send();
    this.car.send();
    this.hub.send();
    this.turn.send();
  }
}

/**
 * Up to MAX_RIVALS cars like the player's, each with its own paint, wear, number and moving wheels, in a few draw calls.
 * All that differs from car to car is in one small texture (`fleet`), a row per car; see FLEET in heroMaterial.ts.
 * The cars in `models` are built at once, others when added. A car that is not there yet is not drawn.
 */
export function createRivals(ctx: GameContext, models: Readonly<Partial<Record<BuiltModel, Object3D>>>) {
  const view = new RoadView(ctx.space);
  const data = new Float32Array(FLEET.width * MAX_RIVALS * 4);
  const fleet = new DataTexture(data, FLEET.width, MAX_RIVALS, RGBAFormat, FloatType);
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * TILE;
  canvas.height = ROWS * TILE;
  const g = canvas.getContext('2d')!;
  const atlas = new CanvasTexture(canvas);
  atlas.flipY = false;
  atlas.colorSpace = SRGBColorSpace;
  atlas.anisotropy = 4;
  const materials: RivalMaterials = createRivalMaterials(ctx, fleet, atlas, [COLUMNS, ROWS]);

  const PLACES = [
    ['mid', 'mid', LAYER.DETAIL_NO_REFLECT],
    ['far', 'far', LAYER.DETAIL_NO_REFLECT],
    ['mirror', 'far', LAYER.REFLECTION_ONLY],
    ['ghostDepth', 'mid', LAYER.DETAIL_NO_REFLECT],
    ['ghost', 'mid', LAYER.DETAIL_NO_REFLECT],
  ] as const;
  type Place = (typeof PLACES)[number][0];
  type Batches = Record<Place, Record<string, Batch>>;

  /** One batch of each of the `geometries` in every place where it is drawn. */
  const batchesOf = (name: string, geometries: Record<Level, Record<string, BufferGeometry>>): Batches => {
    const batches = {} as Batches;
    for (const [place, level, layer] of PLACES) {
      batches[place] = {};
      for (const [key, source] of Object.entries(geometries[level])) {
        if (place !== 'mid' && place !== 'far' && (key === 'glass' || key === 'decals')) continue;
        const material = place === 'ghost' || place === 'ghostDepth' ? materials[place] : key === 'glass' ? materials.glass : key === 'decals' ? materials.decals : level === 'far' ? materials.light : materials.body;
        // Each place takes a copy, so that freeing its buffers leaves the others alone.
        const batch = new Batch(source.clone(), material, /^(wheel|caliper|flap)/.test(key) ? MAX_RIVALS * 2 : MAX_RIVALS, `rivals-${name}-${place}-${key}`, view);
        batch.mesh.layers.set(layer);
        if (key === 'glass' || place === 'ghostDepth') batch.mesh.renderOrder = 2;
        else if (place === 'ghost') batch.mesh.renderOrder = 3;
        else if (key === 'decals') batch.mesh.renderOrder = 1;
        batch.mesh.userData['cold'] = true;
        batch.mesh.visible = false;
        ctx.scene.add(batch.mesh);
        batches[place][key] = batch;
      }
    }
    return batches;
  };
  const listed = (batches: Batches): Batch[] => Object.values(batches).flatMap((group) => Object.values(group));

  const shapes = createWheelShapes(models);
  /** Rim, tyre and brake disc of each axle in one piece: they turn together. */
  const wheelPieces = (id: BuiltModel, level: Level, set: WheelSet): Record<string, BufferGeometry> => {
    const out: Record<string, BufferGeometry> = {};
    for (const end of ['F', 'R'] as End[]) {
      const disc = models[id]!.children.find((node) => node.name === `${level}_disc_${end}`);
      const list = [shapes.get(id, `${level}_`, 'rims', end, set), shapes.get(id, `${level}_`, 'tyres', end, set)].flatMap((shape) => (shape ? [plain(new Mesh(shape))] : []));
      if (disc instanceof Mesh) list.push(plain(disc));
      if (list.length > 0) out[`wheel${end}`] = mergeGeometries(list) as BufferGeometry;
    }
    return out;
  };
  const wheelsOf = (id: BuiltModel, set: WheelSet, name: string) => batchesOf(name, { mid: wheelPieces(id, 'mid', set), far: wheelPieces(id, 'far', set) });

  const fleets: Partial<Record<BuiltModel, Batches>> = {};
  /** What bodies with another spoiler are made of later, noted when a car is added: the player's car takes these meshes out of the model. */
  const unworn: Partial<Record<BuiltModel, Object3D>> = {};
  /** Body and lettering of other shapes than the factory's. Made when somebody drives one so, and then kept. */
  const variants = new Map<string, Batches>();
  const bodies = new WeakMap<VehicleConfig, string>();
  /** Which body a car is drawn with: its model and, after the space, what is not the factory's. */
  const bodyOf = (config: VehicleConfig): string => {
    let key = bodies.get(config);
    if (key === undefined) {
      const changed = SHAPING.flatMap((slot) => (config.parts[slot] === 'stock' ? [] : [config.parts[slot] === 'none' ? 'bare' : config.parts[slot]]));
      bodies.set(config, (key = `${builtModel(config.model)} ${changed.join('-')}`));
    }
    return key;
  };
  /** Splits the long triangles of a body, so that it can be dented. */
  const dentable = (id: BuiltModel, { mid }: Batches) => {
    const meshes = [mid['body'], mid['glass'], mid['decals']].flatMap((batch) => (batch ? [batch.mesh] : []));
    readyForDents(meshes, PLAYER_SPECS[id], LONGEST_EDGE.rival);
  };
  /** Wheel batches by car and choice of wheels. Those of the factory's stay, others are made when a car wants them. */
  const factory = perModel((id) => `${id} ${wheelKey(factoryWheels(id))}`);
  const wheelFleets = new Map<string, { readonly id: BuiltModel; readonly batches: Batches }>();
  const all: Batch[] = [];

  /** Builds one car's batches, in steps. Its model has to be as loaded: the player's car takes it apart. */
  function* adding(id: BuiltModel): Generator<void, void> {
    unworn[id] = new Group().add(...models[id]!.children.flatMap((node) => (node instanceof Mesh && /^(mid|far)_/.test(node.name) ? [node.clone(false)] : [])));
    const body = batchesOf(id, { mid: pieces(id, models[id]!, 'mid'), far: pieces(id, models[id]!, 'far') });
    const wheels = wheelsOf(id, factoryWheels(id), id);
    yield;
    // Now: splitting the long triangles takes too long for the start of a race.
    dentable(id, body);
    fleets[id] = body;
    wheelFleets.set(factory[id], { id, batches: wheels });
    all.push(...listed(body), ...listed(wheels));
  }
  for (const id of BUILT_MODELS) if (models[id]) for (const _ of adding(id));

  const complete = new WeakSet<VehicleConfig>();
  /** Whether all that a car with this look is made of is there. */
  const ready = (config: VehicleConfig): boolean => {
    if (complete.has(config)) return true;
    if (!fleets[builtModel(config.model)] || !carsOf(config).every((id) => models[id])) return false;
    complete.add(config);
    return true;
  };

  /** Numbers the batches made later, for their names. */
  let added = 0;
  const keys = new WeakMap<VehicleConfig, string>();
  /** Which wheel batches a car is drawn with. */
  const wheelsKey = (config: VehicleConfig): string => {
    let key = keys.get(config);
    if (key === undefined) keys.set(config, (key = `${builtModel(config.model)} ${wheelKey(wheelSet(config))}`));
    return key;
  };

  const warm = (batches: Batches, wanted: (place: Place, key: string) => boolean) => {
    for (const [place, group] of Object.entries(batches)) {
      for (const [key, { mesh }] of Object.entries(group)) {
        const cold = !wanted(place as Place, key);
        if (cold && !mesh.userData['cold']) mesh.geometry.dispose();
        mesh.userData['cold'] = cold;
      }
    }
  };

  /**
   * Only the cars in the field are in the memory of the graphics card, with the wheels they are on, and those a ghost may
   * be: the player's, and the stock car, in which the first best lap of a time trial appears in the middle of a run.
   */
  let chosen = '';
  function choose(field: readonly RivalState[], player: VehicleModelId): void {
    const rivals = field.filter(({ config }) => ready(config));
    const others = rivals.filter(({ kind }) => kind !== 'ghost');
    const racing = new Set(others.map(({ config }) => builtModel(config.model)));
    // The car of another player turns see-through beside this one, so it needs both.
    const seeThrough = rivals.filter(({ kind }) => kind === 'ghost' || kind === 'remote');
    const stock = [builtModel(player), builtModel(USUAL_MODEL)].filter((id) => fleets[id]);
    const ghosts = new Set([...stock, ...seeThrough.map(({ config }) => builtModel(config.model))]);
    const onRacing = new Set(others.map(({ config }) => wheelsKey(config)));
    const onGhosts = new Set([...stock.map((id) => factory[id]), ...seeThrough.map(({ config }) => wheelsKey(config))]);
    // Which bodies are on screen: a model may be out with more than one.
    const shapesOf = (configs: readonly VehicleConfig[]) => new Set(configs.map(bodyOf));
    const racingBodies = shapesOf(others.map(({ config }) => config));
    const stockBodies = shapesOf([...stock.map((id) => AS_SOLD[id]), ...seeThrough.map(({ config }) => config)]);
    const next = [racing, ghosts, onRacing, onGhosts, racingBodies, stockBodies].map((set) => [...set].sort()).join(';');
    if (next === chosen) return;
    chosen = next;
    for (const { config } of rivals) {
      const id = builtModel(config.model);
      const body = bodyOf(config);
      if (body === `${id} ` || variants.has(body)) continue;
      const batches = batchesOf(body.replace(' ', '-'), { mid: pieces(id, unworn[id]!, 'mid', config.parts), far: pieces(id, unworn[id]!, 'far', config.parts) });
      dentable(id, batches);
      variants.set(bodyOf(config), batches);
      all.push(...listed(batches));
    }
    /** Glass, calipers and flaps serve every body of a model. */
    const wantedBody = (body: string) => (place: Place, key: string) => {
      const [models_, on] = place.startsWith('ghost') ? [ghosts, stockBodies] : [racing, racingBodies];
      if (key === 'body' || key === 'decals') return on.has(body);
      return models_.has(body.split(' ')[0] as BuiltModel);
    };
    for (const [id, batches] of Object.entries(fleets)) warm(batches!, wantedBody(`${id} `));
    for (const [body, batches] of variants) warm(batches, wantedBody(body));
    for (const { config } of rivals) {
      const key = wheelsKey(config);
      if (wheelFleets.has(key)) continue;
      const id = builtModel(config.model);
      const batches = wheelsOf(id, wheelSet(config), `${id}-${++added}`);
      wheelFleets.set(key, { id, batches });
      all.push(...listed(batches));
    }
    for (const [key, { id, batches }] of wheelFleets) {
      if (key !== factory[id] && !onRacing.has(key) && !onGhosts.has(key)) {
        // Nobody is on them any more: they go altogether.
        for (const batch of listed(batches)) {
          ctx.scene.remove(batch.mesh);
          batch.mesh.geometry.dispose();
          batch.mesh.dispose();
          all.splice(all.indexOf(batch), 1);
        }
        wheelFleets.delete(key);
      } else warm(batches, (place) => (place.startsWith('ghost') ? onGhosts : onRacing).has(key));
    }
    ctx.bus.emit('scene:changed', {});
  }

  const shown: (VehicleConfig | null)[] = Array.from({ length: MAX_RIVALS }, () => null);
  const color = new Color();
  const put = (car: number, column: number, x: number, y: number, z: number, w: number) => {
    const at = (car * FLEET.width + column) * 4;
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = z;
    data[at + 3] = w;
  };

  /** Paint and lettering change only when a car takes a new place in the list. */
  function dress(car: number, config: VehicleConfig): void {
    if (shown[car] === config) return;
    shown[car] = config;
    paintZones(config, (zone, zoneColor, surface) => {
      put(car, zone, zoneColor.r, zoneColor.g, zoneColor.b, 1);
      put(car, FLEET.surface + zone, ...surface);
    });
    color.set(config.glass);
    put(car, FLEET.glass, color.r, color.g, color.b, tinted(config));
    put(car, FLEET.tail, ...tailOf(builtModel(config.model)));
    put(car, FLEET.cabin, ...CABIN_ENDS[builtModel(config.model)], spoilerZone(config));
    put(car, FLEET.shade, ...shadeOf(config));
    const [halfWidth, halfLength, front, rear] = dentShape(PLAYER_SPECS[builtModel(config.model)]);
    put(car, FLEET.dents + 2, halfWidth, halfLength, front, rear);
    g.save();
    g.translate((car % COLUMNS) * TILE, Math.floor(car / COLUMNS) * TILE);
    drawDecals(g, config, TILE);
    g.restore();
    atlas.needsUpdate = true;
  }

  /** Where the leader of the grid stood at the start: snow builds up from there. */
  let started = 0;
  ctx.bus.on('game:reset', () => (started = NaN));

  /** One bit for each car that was hit, in this frame. */
  let hurt = 0;
  const matrix = new Matrix4();
  const position = new Vector3();
  const one = new Vector3(1, 1, 1);
  const rotation = new Quaternion();
  const euler = new Euler();

  function add(rival: RivalState, car: number, alpha: number, playerS: number, playerX: number, time: number): void {
    const id = builtModel(rival.config.model);
    const batches = fleets[id]!;
    const wheels = wheelFleets.get(wheelsKey(rival.config))!.batches;
    // Painted even while it is not there, so that nothing is left to do when it appears.
    dress(car, rival.config);
    const opacity = rival.opacity ?? 1;
    if (opacity <= 0) return;
    const seeThrough = rival.kind === 'ghost' || opacity < 1;
    const { s, x, yaw } = lerpState(rival, alpha, AT);
    // The shared vertex shader lays this along the track and tilts it with the road ('vehicle' placement).
    const drop = RIDE_DROP[rival.config.parts.ride];
    rotation.setFromEuler(euler.set(rival.pitch, yaw, -rival.roll, 'YXZ'));
    // The body goes down along its own upright, and the wheels back up by as much.
    position.set(0, -drop, 0).applyQuaternion(rotation);
    matrix.compose(position.set(x + position.x, rival.bob + position.y, ctx.space.toZ(s) + position.z), rotation, one);
    const shape = variants.get(bodyOf(rival.config));
    const level: Level = Math.hypot(s - playerS, x - playerX) < NEAR ? 'mid' : 'far';
    let heat = 0;
    for (let pass = 0; pass < 2; pass++) {
      const place: Place = seeThrough ? (pass === 0 ? 'ghostDepth' : 'ghost') : pass === 0 ? level : 'mirror';
      const group = batches[place];
      const body = shape?.[place] ?? group;
      body['body']!.add(car, matrix, NO_WHEEL, STILL);
      group['glass']?.add(car, matrix, NO_WHEEL, STILL);
      body['decals']?.add(car, matrix, NO_WHEEL, STILL);
      const fitted = PLAYER_SPECS[id].wheels;
      for (let i = 0; i < fitted.length; i++) {
        const at = fitted[i]!.position;
        const wheel = rival.wheels[i]!;
        const side = at[0] < 0 ? -1 : 1;
        const front = i < 2;
        TURN[0] = wheel.steer;
        TURN[1] = wheel.camber;
        TURN[2] = wheel.spin % (2 * Math.PI);
        heat = Math.max(heat, wheel.brakeHeat);
        const up = at[1] + wheelRise(wheel.travel, drop);
        wheels[place][front ? 'wheelF' : 'wheelR']?.add(car, matrix, hubAt(at[0], up, at[2], side), TURN);
        group[front ? 'caliperF' : 'caliperR']?.add(car, matrix, hubAt(at[0], up, at[2], side * 2), TURN);
        const flap = FLAPS[id][i]!;
        SWING[2] = flapSwing(rival.speed, time, i + car);
        group[front ? 'flapF' : 'flapR']?.add(car, matrix, hubAt(flap[0], flap[1] + flapLift(drop), flap[2], 3), SWING);
      }
    }
    // A wreck's lamps are dead.
    const lamps = rival.wrecked ? 0 : 1;
    put(car, FLEET.lights, (2.6 + 5 * rival.brake) * lamps, 4 * lamps, 6, 6 * lamps);
    put(car, FLEET.lights + 1, 0.8 * lamps, rival.reversing ? 5 * lamps : 0, rival.config.wear, kitZone(rival.config));
    const { hits } = rival;
    const frontLeft = hits?.[0] ?? 0;
    const frontRight = hits?.[1] ?? 0;
    const left = hits?.[2] ?? 0;
    const right = hits?.[3] ?? 0;
    const rearLeft = hits?.[4] ?? 0;
    const rearRight = hits?.[5] ?? 0;
    put(car, FLEET.dents, frontLeft, frontRight, left, right);
    const worst = Math.max(frontLeft, frontRight, left, right, rearLeft, rearRight);
    put(car, FLEET.dents + 1, rearLeft, rearRight, PLAYER_SPECS[id].wheels[2]!.radius, worst);
    if (worst > 0) hurt |= 1 << car;
    put(car, FLEET.lights + 2, heat, ctx.track.map === 'snow' ? snowAfter(s - started) : 0, liveryIndex(rival.config), rival.kind === 'ghost' ? Math.min(1, Math.max(0.12, (Math.abs(s - playerS) - 3) / 9)) : opacity);
  }

  atlas.needsUpdate = true;

  const update = ({ sim, alpha, time }: FrameInfo, playerModel: VehicleModelId): void => {
    for (const batch of all) batch.mesh.count = 0;
    const player = lerpState(sim.player, alpha);
    const count = Math.min(MAX_RIVALS, sim.rivals.length);
    if (!(sim.player.s >= started)) started = sim.player.s;
    choose(sim.rivals, playerModel);
    hurt = 0;
    for (let i = 0; i < count; i++) if (ready(sim.rivals[i]!.config)) add(sim.rivals[i]!, i, alpha, player.s, player.x, time);
    for (const batch of all) batch.finish(hurt);
    if (count > 0) fleet.needsUpdate = true;
  };

  return Object.assign(update, { adding, ready });
}
