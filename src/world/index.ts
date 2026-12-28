import { BoxGeometry, Color, Vector3, type Material } from 'three';
import { CHUNK_LENGTH } from '../core/config';
import { RoadView } from '../core/inView';
import type { LightEmitter } from '../core/lights';
import type { MakeStandIn } from '../core/standIns';
import { LAYER } from '../core/stages';
import type { GameContext, ParkedVehicle, Placement, WorldModule } from '../core/types';
import { FACADE_ATTRIBUTES, facadeExtension, plainFacadeExtension } from './facade';
import { createGround } from './ground';
import { findStretch } from './districts';
import { ZONES } from './glsl';
import { createKit, SLICES, thinnedPart, type KitName } from './kit';
import { AIR_ATTRIBUTES, airExtension, airGeometry, PEOPLE_ATTRIBUTES, peopleExtension, personGeometry } from './life';
import { ChunkPlan, LAMP, LAMPS_PER_CHUNK, MAX_SIGN_LIGHTS, planSteps, SIGN_COLORS } from './layout';
import { PART_ATTRIBUTES, partExtension, plainPartExtension } from './parts';
import { GLOBE_ATTRIBUTES, globeExtension, globeGeometry } from './orrery';
import { Pool, type InstanceList } from './pools';
import { createRaceLine } from './road';
import { glyphAtlas, SIGN_ATTRIBUTES, signExtension } from './signs';
import { loadSurfaceTextures } from './surfaceTextures';

// Loaded before anything is built, so the first frame is already complete.
const textures = await loadSurfaceTextures();

/** Metres of street kept behind the player, for the chase camera and mirrors. */
const BEHIND = CHUNK_LENGTH;

interface PartSetup {
  /** Room per chunk, averaged over all chunks in reach. */
  max: number;
  /** Metres ahead at which the part is still drawn. */
  reach: number;
  reflect?: boolean;
  /** Too small, too high up or too close to its wall for a shadow that anyone would miss. */
  shadeless?: boolean;
}

/** Small parts end where haze and distance hide them. Tall and lit ones go all the way. */
const PARTS: Readonly<Record<KitName, PartSetup>> = {
  box: { max: 300, reach: 1000, reflect: true },
  strip: { max: 190, reach: 1000, reflect: true, shadeless: true },
  beam: { max: 24, reach: 1000, reflect: true },
  lightStrip: { max: 6, reach: 640, reflect: true },
  pipe: { max: 40, reach: 400, reflect: true },
  pipeBracket: { max: 4, reach: 64, shadeless: true },
  acUnit: { max: 90, reach: 256, shadeless: true },
  balcony: { max: 60, reach: 384, reflect: true },
  fireEscape: { max: 50, reach: 320, reflect: true },
  louvre: { max: 30, reach: 192, shadeless: true },
  duct: { max: 60, reach: 320, shadeless: true },
  awning: { max: 20, reach: 256 },
  waterTank: { max: 8, reach: 384, shadeless: true },
  roofUnit: { max: 18, reach: 256, shadeless: true },
  roofHut: { max: 8, reach: 384, shadeless: true },
  antenna: { max: 16, reach: 512, shadeless: true },
  lamp: { max: 4, reach: 1000, reflect: true },
  bollard: { max: 36, reach: 448 },
  gantry: { max: 1, reach: 1000, reflect: true },
  footbridge: { max: 1, reach: 1000, reflect: true },
  cables: { max: 4, reach: 384, shadeless: true },
  bin: { max: 10, reach: 192 },
  cabinet: { max: 10, reach: 192 },
  standpipe: { max: 8, reach: 128 },
  newsbox: { max: 8, reach: 192 },
  dumpster: { max: 10, reach: 256 },
  barrier: { max: 8, reach: 256 },
  adPanel: { max: 6, reach: 1000, reflect: true },
  shelter: { max: 6, reach: 384, reflect: true },
  kiosk: { max: 6, reach: 384, reflect: true },
  treePlanter: { max: 6, reach: 320 },
  guardRail: { max: 32, reach: 256 },
  jersey: { max: 32, reach: 320 },
  hoarding: { max: 32, reach: 384, reflect: true },
  cone: { max: 24, reach: 192 },
  pipeBridge: { max: 1, reach: 512, reflect: true },
  lightString: { max: 3, reach: 384, reflect: true, shadeless: true },
  signGantry: { max: 1, reach: 1000, reflect: true },
  tunnelSection: { max: 8, reach: 1000, reflect: true },
  tunnelPortal: { max: 1, reach: 1000, reflect: true },
  orrery: { max: 1, reach: 1000, reflect: true },
  laneSignal: { max: 1, reach: 512, reflect: true, shadeless: true },
  exitDoor: { max: 1, reach: 512, reflect: true, shadeless: true },
  sosPoint: { max: 1, reach: 512, reflect: true, shadeless: true },
  jetFan: { max: 2, reach: 256, shadeless: true },
  parapet: { max: 32, reach: 384 },
  noiseWall: { max: 32, reach: 448, reflect: true },
  scaffold: { max: 48, reach: 256, reflect: true },
  fence: { max: 32, reach: 256 },
  container: { max: 40, reach: 384, reflect: true },
  conveyor: { max: 1, reach: 640, reflect: true },
  pipeRack: { max: 16, reach: 384, reflect: true },
  gatehouse: { max: 4, reach: 384, reflect: true },
  pallets: { max: 16, reach: 256 },
  silo: { max: 10, reach: 512, reflect: true },
  tank: { max: 5, reach: 512, reflect: true },
  chimney: { max: 2, reach: 1000 },
  crane: { max: 2, reach: 1000 },
  rumble: { max: 20, reach: 320, shadeless: true },
  tyreWall: { max: 14, reach: 256 },
  catchFence: { max: 18, reach: 256 },
  chevronL: { max: 5, reach: 384, reflect: true },
  chevronR: { max: 5, reach: 384, reflect: true },
  brake1: { max: 2, reach: 320, reflect: true },
  brake2: { max: 2, reach: 320, reflect: true },
  brake3: { max: 2, reach: 320, reflect: true },
  startGantry: { max: 1, reach: 1000, reflect: true },
  startLine: { max: 1, reach: 320 },
  gridBox: { max: 6, reach: 192 },
  grandstand: { max: 8, reach: 384, reflect: true },
  crowd: { max: 8, reach: 256 },
};

/** Metres ahead at which parked vehicles are still drawn. */
const PARKED_REACH = 256;
const PEOPLE_REACH = 160;
/** Parts that join up along the road, so they have to bend with it. */
const ALONG: ReadonlySet<KitName> = new Set<KitName>(['box', 'strip', 'beam', 'lightStrip', 'guardRail', 'jersey', 'hoarding', 'tunnelSection', 'parapet', 'noiseWall', 'fence', 'scaffold', 'rumble', 'tyreWall', 'catchFence']);

/** With about 60 pools, a new chunk is complete after 8 frames. */
const POOLS_PER_FRAME = 8;

interface Slot {
  readonly plan: ChunkPlan;
  readonly lamps: LightEmitter[];
  readonly signs: LightEmitter[];
}

export function createWorld(ctx: GameContext): WorldModule {
  const { surfaces, scene, quality } = ctx;
  const count = Math.ceil((quality.drawDistance + BEHIND) / CHUNK_LENGTH) + 1;
  const reach = (metres: number) => Math.min(count, Math.ceil((metres + BEHIND) / CHUNK_LENGTH) + 1);
  const view = new RoadView(ctx.space);
  // Cut along the road, so that long pieces follow a bend.
  const box = () => new BoxGeometry(1, 1, 1, 1, 1, SLICES);

  const facadeMaterials = {
    flat: surfaces.standard({ roughness: 1 }, 'none', facadeExtension('flat', textures)),
    clay: surfaces.standard({ roughness: 1 }, 'none', facadeExtension('clay', textures)),
    pbr: surfaces.standard({ roughness: 1 }, 'surface', facadeExtension('pbr', textures)),
  };
  const facades = new Pool(scene, box(), facadeMaterials.pbr, LAYER.SHARED, 24, count, FACADE_ATTRIBUTES, view);
  ctx.stageMaterials.bind(facades.mesh, facadeMaterials);
  // What the mirror and the street cube draw instead while that is on trial, see core/standIns.ts.
  facades.mesh.userData['standIn'] = (() => ({ material: surfaces.plain({}, plainFacadeExtension()) })) satisfies MakeStandIn;

  const glyphs = glyphAtlas(ctx.rng.fork('glyphs'));
  const signMaterials = {
    clay: surfaces.standard({ roughness: 1 }, 'none', signExtension(glyphs, 'clay'), 'rigid'),
    pbr: surfaces.standard({ roughness: 0.45 }, 'none', signExtension(glyphs, 'pbr'), 'rigid'),
  };
  const signs = new Pool(scene, box(), signMaterials.pbr, LAYER.DETAIL, 48, count, SIGN_ATTRIBUTES, view);
  ctx.stageMaterials.bind(signs.mesh, signMaterials);

  const partMaterials = (placement: Placement) => ({
    clay: surfaces.standard({ roughness: 1, vertexColors: true }, 'none', partExtension('clay', textures), placement),
    pbr: surfaces.standard({ roughness: 0.95, vertexColors: true }, 'surface', partExtension('pbr', textures), placement),
  });
  const upright = partMaterials('rigid');
  const along = partMaterials('road');
  const fine = quality.name !== 'low';
  const kit = createKit(fine);
  const parts = new Map<KitName, Pool>();
  const plain = new Map<Placement, Material>();
  const plainPart = (placement: Placement): Material => {
    let material = plain.get(placement);
    if (!material) plain.set(placement, (material = surfaces.plain({ vertexColors: true }, plainPartExtension, placement)));
    return material;
  };
  for (const [name, setup] of Object.entries(PARTS) as [KitName, PartSetup][]) {
    const layer = setup.reflect && (fine || name !== 'orrery') ? LAYER.DETAIL : LAYER.DETAIL_NO_REFLECT;
    const set = ALONG.has(name) ? along : upright;
    const pool = new Pool(scene, kit[name], set.pbr, layer, setup.max, reach(setup.reach), PART_ATTRIBUTES, view);
    pool.mesh.name = name;
    // Render lets everything cast that has not chosen for itself.
    if (setup.shadeless) pool.mesh.receiveShadow = true;
    ctx.stageMaterials.bind(pool.mesh, set);
    if (layer === LAYER.DETAIL) {
      pool.mesh.userData['standIn'] = (() => {
        // Thin dark lines on the walls, too fine to be seen in a reflection.
        if (name === 'pipe') return 'hidden';
        const geometry = thinnedPart(kit[name]);
        return { material: plainPart(set === along ? 'road' : 'rigid'), ...(geometry && { geometry }) };
      }) satisfies MakeStandIn;
    }
    parts.set(name, pool);
  }

  const personMaterial = surfaces.standard({ roughness: 0.75 }, 'surface', peopleExtension, 'road');
  const people = [false, true].map(
    (umbrella) => new Pool(scene, personGeometry(umbrella), personMaterial, LAYER.DETAIL_NO_REFLECT, 26, reach(PEOPLE_REACH), PEOPLE_ATTRIBUTES),
  );
  const airMaterial = surfaces.standard({ transparent: true, depthWrite: false, roughness: 1 }, 'none', airExtension, 'rigid');
  const air = new Pool(scene, airGeometry(), airMaterial, LAYER.FX, 30, reach(PEOPLE_REACH), AIR_ATTRIBUTES);
  air.mesh.renderOrder = 5;

  // Mirrored on every quality: in the wet road the globes are what one sees.
  const globes = new Pool(scene, globeGeometry(fine), surfaces.standard({ roughness: 0.35 }, 'none', globeExtension, 'rigid'), LAYER.DETAIL, 1, count, GLOBE_ATTRIBUTES);
  globes.mesh.receiveShadow = true;

  const emitter = (kind: LightEmitter['kind'], color: Color, intensity: number, range: number, volumetric: number) =>
    ctx.lights.add({ kind, position: new Vector3(), color, intensity, range, volumetric, priority: 1, enabled: true });
  // One more than is drawn: the next chunk is planned in it ahead of time.
  const slots: Slot[] = Array.from({ length: count + 1 }, () => ({
    plan: new ChunkPlan(),
    lamps: Array.from({ length: LAMPS_PER_CHUNK }, () => emitter('lamp', new Color(0.72, 0.81, 0.89), LAMP.intensity, 40, 1)),
    signs: Array.from({ length: MAX_SIGN_LIGHTS }, () => emitter('sign', new Color(), 0, 24, 0.5)),
  }));
  const raceLine = createRaceLine(ctx.track);
  const placeGround = createGround(ctx, count, textures, raceLine);

  let drawnFirst = Number.NaN;
  let drawnOrigin = Number.NaN;

  const parked: ParkedVehicle[] = [];

  /** Every pool with the list it takes from a chunk. */
  const feeds: readonly (readonly [Pool, (plan: ChunkPlan) => InstanceList | undefined])[] = [
    [facades, (plan) => plan.facades],
    [signs, (plan) => plan.signs],
    ...people.map((pool, k) => [pool, (plan: ChunkPlan) => plan.people[k]] as const),
    [air, (plan) => plan.air],
    [globes, (plan) => plan.globes],
    ...[...parts].map(([name, pool]) => [pool, (plan: ChunkPlan) => plan.parts.get(name)] as const),
  ];
  const toZ = (s: number) => ctx.space.toZ(s);
  const slotAt = (index: number) => slots[((index % slots.length) + slots.length) % slots.length] as Slot;
  /** Next pool to refill, and the first chunk it is filled for. */
  let next = feeds.length;
  let packed = 0;

  /**
   * Refills some pools with the chunks in reach. A chunk comes in behind the haze and leaves behind the player,
   * so nobody sees that the pools change over several frames instead of all at once.
   */
  function pack(budget: number): void {
    for (const end = Math.min(feeds.length, next + budget); next < end; next++) {
      const [pool, listOf] = feeds[next]!;
      pool.begin(packed * CHUNK_LENGTH);
      for (let i = 0; i < pool.reach; i++) {
        const list = listOf(slotAt(packed + i).plan);
        if (list) pool.appendChunk(i, list, -i * CHUNK_LENGTH);
      }
      pool.commit();
      pool.placeFor(toZ);
    }
  }

  let planning: { index: number; steps: Generator<void, void> } | null = null;

  /** Starts planning a chunk, or goes on with it. */
  function plan(index: number, whole: boolean): void {
    if (planning?.index !== index) {
      const slot = slotAt(index);
      if (slot.plan.index === index) return;
      // The same street on every lap.
      const place = ctx.track.chunk(index);
      planning = { index, steps: planSteps(slot.plan, place, ctx.rng.fork('chunk', place), quality.propDensity, ctx.track) };
    }
    let done = planning.steps.next().done;
    while (whole && !done) done = planning.steps.next().done;
    // A half-planned chunk belongs to no place, so it is started again if the player jumps elsewhere.
    slotAt(index).plan.index = done ? index : Number.NaN;
    if (done) planning = null;
  }

  function gatherParked(first: number): void {
    parked.length = 0;
    for (let i = 0; i < reach(PARKED_REACH); i++) {
      const { plan } = slotAt(first + i);
      for (const car of plan.parked) parked.push({ ...car, s: car.s + plan.index * CHUNK_LENGTH });
    }
  }

  function placeLights({ plan, lamps, signs: signLights }: Slot): void {
    const base = ctx.space.toZ(plan.index * CHUNK_LENGTH);
    lamps.forEach((lamp, i) => {
      const [x, y, z] = plan.lamps[i] as [number, number, number];
      lamp.position.set(x, y, base + z);
      lamp.intensity = plan.lampIntensity;
      lamp.enabled = true;
    });
    signLights.forEach((light, i) => {
      const planned = plan.lights[i]!;
      light.enabled = i < plan.lightCount;
      if (!light.enabled) return;
      light.position.set(planned.x, planned.y, base + planned.z);
      light.color.setRGB(...(SIGN_COLORS[planned.color] as [number, number, number]));
      light.intensity = planned.intensity;
      light.volumetric = planned.haze;
    });
  }

  /** Tells the shaders where the tunnel and the elevated road are. */
  function placeZones(first: number): void {
    for (const [kind, zone] of [['tunnel', ZONES.uTunnel], ['elevated', ZONES.uDeck]] as const) {
      const stretch = findStretch(kind, first, first + count - 1, ctx.track);
      if (stretch) zone.value.set(ctx.space.toZ((stretch[1] + 1) * CHUNK_LENGTH), ctx.space.toZ(stretch[0] * CHUNK_LENGTH));
      else zone.value.set(1, 0);
    }
    ctx.uniforms.uShelter.value.copy(ZONES.uTunnel.value);
  }

  return {
    stats: { chunks: count },
    parked,
    update({ sim, dt }) {
      const first = Math.floor((sim.player.s - BEHIND) / CHUNK_LENGTH);
      // A frozen or stepped picture must be complete at once.
      const live = dt > 0 && dt < 0.1;
      if (first === drawnFirst && ctx.space.originS === drawnOrigin) {
        if (next < feeds.length) pack(live ? POOLS_PER_FRAME : feeds.length);
        else if (live) plan(first + count, false);
        return;
      }
      const moved = first !== drawnFirst;
      // Finish the last chunk before its slots are used again.
      if (moved) pack(feeds.length);
      // While driving the new chunk is usually planned already. After a restart or stepTo they must all be there at once.
      for (let index = first; index < first + count; index++) {
        plan(index, true);
        placeLights(slotAt(index));
      }
      // The spare slot is not drawn, and its lights would stay where its last chunk was.
      const spare = slotAt(first + count);
      for (const light of [...spare.lamps, ...spare.signs]) light.enabled = false;
      if (moved) {
        next = 0;
        packed = first;
        gatherParked(first);
      }
      for (const [pool] of feeds) pool.placeFor(toZ);
      // Driving on: the pools follow in the next frames. After a jump everything has to be there.
      if (!live || first !== drawnFirst + 1) pack(feeds.length);
      raceLine.update(ctx.space.originS);
      placeZones(first);
      placeGround(ctx.space.toZ(first * CHUNK_LENGTH));
      drawnFirst = first;
      drawnOrigin = ctx.space.originS;
    },
  };
}
