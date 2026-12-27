import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DynamicDrawUsage,
  Euler,
  FloatType,
  InstancedBufferAttribute,
  InstancedMesh,
  InterleavedBufferAttribute,
  MathUtils,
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
import { LAYER } from '../core/stages';
import { lerpState, type FrameInfo, type GameContext, type RivalState } from '../core/types';
import { defaultVehicleConfig, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';
import { PLAYER_SPECS } from '../core/vehicleSpecs';
import { builtModel, flapSwing, flapPlace, perModel, snowAfter, tailOf, type BuiltModel } from './carModels';
import { dentShape, LONGEST_EDGE, readyForDents } from './damage';
import { drawDecals } from './heroDecals';
import { createRivalMaterials, FLEET, liveryIndex, paintZones, type RivalMaterials } from './heroMaterial';

/** Tiles in the shared lettering atlas, and so the largest grid. */
const COLUMNS = 4;
const ROWS = 2;
const TILE = 512;
export const MAX_RIVALS = COLUMNS * ROWS;

/** Metres: the middle version up to here, the far one beyond. */
const NEAR = 20;

/** Meshes of the model that move with a wheel; the rest is one piece. */
const WHEEL = /^(rims|tyres|disc|caliper|flap)_(?:[a-z]+_)?([FR])$/;
/** Tyres each car comes with; every other slot is stock. */
const TYRES: Readonly<Record<BuiltModel, string>> = { h7: 'stock', hatch: 'rally', muscle: 'stock', rally: 'rally', gt: 'stock', hyper: 'stock' };
type Level = 'mid' | 'far';

/** One geometry as plain floats, with exactly the attributes the paint reads. Compressed files store them packed. */
export function plain(mesh: Mesh): BufferGeometry {
  mesh.updateMatrix();
  const out = new BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['uv1', 2], ['uv2', 2]] as const) {
    const from = mesh.geometry.getAttribute(name);
    const count = mesh.geometry.getAttribute('position').count;
    const data = new Float32Array(count * size);
    if (from) {
      // Straight from the array: getComponent() for every number is several times slower.
      const interleaved = from instanceof InterleavedBufferAttribute;
      const array = interleaved ? from.data.array : from.array;
      const stride = interleaved ? from.data.stride : from.itemSize;
      const offset = interleaved ? from.offset : 0;
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < size; k++) {
          const value = array[i * stride + offset + k]!;
          data[i * size + k] = from.normalized ? MathUtils.denormalize(value, array) : value;
        }
      }
    }
    out.setAttribute(name, new BufferAttribute(data, size));
  }
  out.setIndex(mesh.geometry.index!.clone());
  return out.applyMatrix4(mesh.matrix);
}

/** The stock parts of one level, sorted into what is drawn together. */
function pieces(id: BuiltModel, model: Object3D, level: Level) {
  const sorted: Record<string, BufferGeometry[]> = {};
  for (const node of model.children) {
    if (!(node instanceof Mesh) || !node.name.startsWith(`${level}_`)) continue;
    const name = node.name.slice(level.length + 1);
    const wheel = WHEEL.exec(name);
    const [, slot, option] = /^(?:decal_)?(rims|tyres|spoiler|hood|frontBumper|rearBumper|sideSkirts)_([a-z]+)/.exec(name) ?? [];
    if (option && option !== (slot === 'tyres' ? TYRES[id] : 'stock')) continue;
    const key = wheel ? `${wheel[1] === 'caliper' || wheel[1] === 'flap' ? wheel[1] : 'wheel'}${wheel[2]}` : name === 'glass' ? 'glass' : name.startsWith('decal') ? 'decals' : 'body';
    (sorted[key] ??= []).push(plain(node));
  }
  return Object.fromEntries(Object.entries(sorted).map(([key, list]) => [key, mergeGeometries(list) as BufferGeometry]));
}

const STILL = [0, 0, 0] as const;
const NO_WHEEL = [0, 0, 0, 0] as const;

/** An instanced mesh plus what each instance tells the shader: which car it is, and where its wheel is. */
class Batch {
  readonly mesh: InstancedMesh;
  private readonly car: InstancedBufferAttribute;
  private readonly hub: InstancedBufferAttribute;
  private readonly turn: InstancedBufferAttribute;

  constructor(geometry: BufferGeometry, material: Material, max: number, name: string) {
    // Its own attributes, so the same geometry can serve the picture and the mirror with different counts.
    const own = new BufferGeometry();
    for (const [key, value] of Object.entries(geometry.attributes)) own.setAttribute(key, value);
    own.setIndex(geometry.index);
    const add = (key: string, size: number) => {
      const attribute = new InstancedBufferAttribute(new Float32Array(max * size), size).setUsage(DynamicDrawUsage);
      own.setAttribute(key, attribute);
      return attribute;
    };
    this.car = add('aCar', 1);
    this.hub = add('aHub', 4);
    this.turn = add('aTurn', 3);
    this.mesh = new InstancedMesh(own, material, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = name;
    this.mesh.count = 0;
  }

  add(car: number, matrix: Matrix4, hub: readonly number[], turn: readonly number[]): void {
    const i = this.mesh.count++;
    this.mesh.setMatrixAt(i, matrix);
    this.car.setX(i, car);
    this.hub.set(hub, i * 4);
    this.turn.set(turn, i * 3);
  }

  finish(): void {
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.count === 0) return;
    for (const attribute of [this.mesh.instanceMatrix, this.car, this.hub, this.turn]) attribute.needsUpdate = true;
  }
}

/**
 * Up to MAX_RIVALS cars like the player's, each with its own paint, wear, number and moving wheels, in a few draw calls.
 * All that differs from car to car is in one small texture (`fleet`), a row per car; see FLEET in heroMaterial.ts.
 */
export function createRivals(ctx: GameContext, models: Readonly<Record<BuiltModel, Object3D>>): (frame: FrameInfo, playerModel: VehicleModelId) => void {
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

  const fleetOf = (id: BuiltModel) => {
    // Merged once per level. Each place takes a copy, so that freeing its buffers leaves the others alone.
    const merged: Record<Level, Record<string, BufferGeometry>> = { mid: pieces(id, models[id], 'mid'), far: pieces(id, models[id], 'far') };
    const batches = {} as Record<Level | 'mirror' | 'ghost' | 'ghostDepth', Record<string, Batch>>;
    for (const [place, level, layer] of [
      ['mid', 'mid', LAYER.DETAIL_NO_REFLECT],
      ['far', 'far', LAYER.DETAIL_NO_REFLECT],
      ['mirror', 'far', LAYER.REFLECTION_ONLY],
      ['ghostDepth', 'mid', LAYER.DETAIL_NO_REFLECT],
      ['ghost', 'mid', LAYER.DETAIL_NO_REFLECT],
    ] as const) {
      batches[place] = {};
      for (const [key, source] of Object.entries(merged[level])) {
        if (place !== 'mid' && place !== 'far' && (key === 'glass' || key === 'decals')) continue;
        const material = place === 'ghost' || place === 'ghostDepth' ? materials[place] : key === 'glass' ? materials.glass : key === 'decals' ? materials.decals : level === 'far' ? materials.light : materials.body;
        const batch = new Batch(source.clone(), material, /^(wheel|caliper|flap)/.test(key) ? MAX_RIVALS * 2 : MAX_RIVALS, `rivals-${id}-${place}-${key}`);
        batch.mesh.layers.set(layer);
        if (key === 'glass' || place === 'ghostDepth') batch.mesh.renderOrder = 2;
        else if (place === 'ghost') batch.mesh.renderOrder = 3;
        else if (key === 'decals') batch.mesh.renderOrder = 1;
        ctx.scene.add(batch.mesh);
        batches[place][key] = batch;
      }
    }
    return batches;
  };
  const fleets = perModel(fleetOf);
  const all = Object.values(fleets).flatMap((batches) => Object.values(batches).flatMap((group) => Object.values(group)));
  // At load: splitting the long triangles takes too long for the start of a race.
  for (const [id, { mid }] of Object.entries(fleets)) {
    const meshes = [mid['body'], mid['glass'], mid['decals']].flatMap((batch) => (batch ? [batch.mesh] : []));
    readyForDents(meshes, PLAYER_SPECS[id as BuiltModel], LONGEST_EDGE.rival);
  }
  for (const batch of all) batch.mesh.userData['cold'] = true;

  /**
   * Only the cars in the field are in the memory of the graphics card, and those a ghost may be: the player's, and the
   * stock car, in which the first best lap of a time trial appears in the middle of a run.
   */
  let chosen = '';
  function choose(rivals: readonly RivalState[], player: VehicleModelId): void {
    const racing = new Set(rivals.filter(({ kind }) => kind !== 'ghost').map(({ config }) => builtModel(config.model)));
    const ghosts = new Set([builtModel(player), builtModel(defaultVehicleConfig().model), ...rivals.filter(({ kind }) => kind === 'ghost').map(({ config }) => builtModel(config.model))]);
    const next = `${[...racing].sort()} ${[...ghosts].sort()}`;
    if (next === chosen) return;
    chosen = next;
    for (const [id, batches] of Object.entries(fleets)) {
      for (const [place, group] of Object.entries(batches)) {
        const cold = !(place.startsWith('ghost') ? ghosts : racing).has(id as BuiltModel);
        for (const { mesh } of Object.values(group)) {
          if (cold && !mesh.userData['cold']) mesh.geometry.dispose();
          mesh.userData['cold'] = cold;
        }
      }
    }
    ctx.bus.emit('scene:changed', {});
  }

  const shown: (VehicleConfig | null)[] = Array.from({ length: MAX_RIVALS }, () => null);
  const color = new Color();
  const put = (car: number, column: number, x: number, y: number, z: number, w: number) => data.set([x, y, z, w], (car * FLEET.width + column) * 4);

  /** Paint and lettering change only when a car takes a new place in the list. */
  function dress(car: number, config: VehicleConfig): void {
    if (shown[car] === config) return;
    shown[car] = config;
    paintZones(config, (zone, zoneColor, surface) => {
      put(car, zone, zoneColor.r, zoneColor.g, zoneColor.b, 1);
      put(car, FLEET.surface + zone, ...surface);
    });
    color.set(config.glass);
    put(car, FLEET.glass, color.r, color.g, color.b, 1);
    put(car, FLEET.tail, ...tailOf(builtModel(config.model)));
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

  const matrix = new Matrix4();
  const position = new Vector3();
  const one = new Vector3(1, 1, 1);
  const rotation = new Quaternion();
  const euler = new Euler();

  function add(rival: RivalState, car: number, alpha: number, playerS: number, playerX: number, time: number): void {
    const id = builtModel(rival.config.model);
    const batches = fleets[id];
    dress(car, rival.config);
    const { s, x, yaw } = lerpState(rival, alpha);
    // The shared vertex shader lays this along the track and tilts it with the road ('vehicle' placement).
    matrix.compose(position.set(x, rival.bob, ctx.space.toZ(s)), rotation.setFromEuler(euler.set(rival.pitch, yaw, -rival.roll, 'YXZ')), one);
    const level: Level = Math.hypot(s - playerS, x - playerX) < NEAR ? 'mid' : 'far';
    let heat = 0;
    for (const group of rival.kind === 'ghost' ? [batches.ghostDepth, batches.ghost] : [batches[level], batches.mirror]) {
      group['body']!.add(car, matrix, NO_WHEEL, STILL);
      group['glass']?.add(car, matrix, NO_WHEEL, STILL);
      group['decals']?.add(car, matrix, NO_WHEEL, STILL);
      PLAYER_SPECS[id].wheels.forEach(({ position: at, radius }, i) => {
        const wheel = rival.wheels[i]!;
        const side = at[0] < 0 ? -1 : 1;
        const end = i < 2 ? 'F' : 'R';
        const turn = [wheel.steer, wheel.camber, wheel.spin % (2 * Math.PI)];
        heat = Math.max(heat, wheel.brakeHeat);
        group[`wheel${end}`]!.add(car, matrix, [at[0], at[1] + wheel.travel, at[2], side], turn);
        group[`caliper${end}`]?.add(car, matrix, [at[0], at[1] + wheel.travel, at[2], side * 2], turn);
        group[`flap${end}`]?.add(car, matrix, [...flapPlace(at, radius), 3], [0, 0, flapSwing(rival.speed, time, i + car)]);
      });
    }
    // A wreck's lamps are dead.
    const lamps = rival.wrecked ? 0 : 1;
    put(car, FLEET.lights, (2.6 + 5 * rival.brake) * lamps, 4 * lamps, 6, 6 * lamps);
    put(car, FLEET.lights + 1, 0.8 * lamps, rival.reversing ? 5 * lamps : 0, rival.config.wear, 0);
    const [frontLeft = 0, frontRight = 0, left = 0, right = 0, rearLeft = 0, rearRight = 0] = rival.hits ?? [];
    put(car, FLEET.dents, frontLeft, frontRight, left, right);
    put(car, FLEET.dents + 1, rearLeft, rearRight, PLAYER_SPECS[id].wheels[2]!.radius, Math.max(frontLeft, frontRight, left, right, rearLeft, rearRight));
    put(car, FLEET.lights + 2, heat, ctx.track.map === 'snow' ? snowAfter(s - started) : 0, liveryIndex(rival.config), rival.kind === 'ghost' ? Math.min(1, Math.max(0.12, (Math.abs(s - playerS) - 3) / 9)) : 1);
  }

  atlas.needsUpdate = true;

  return ({ sim, alpha, time }, playerModel) => {
    for (const batch of all) batch.mesh.count = 0;
    const player = lerpState(sim.player, alpha);
    const count = Math.min(MAX_RIVALS, sim.rivals.length);
    if (!(sim.player.s >= started)) started = sim.player.s;
    choose(sim.rivals, playerModel);
    for (let i = 0; i < count; i++) add(sim.rivals[i]!, i, alpha, player.s, player.x, time);
    for (const batch of all) batch.finish();
    if (count > 0) fleet.needsUpdate = true;
  };
}
