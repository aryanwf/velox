import { CHUNK_LENGTH, ROAD } from '../core/config';
import type { Rng } from '../core/rng';
import type { Track } from '../core/track';
import type { ParkedVehicle } from '../core/types';
import { TRAFFIC_SPECS } from '../core/vehicleSpecs';
import { NO_RACE, planRace, raceZones, type RaceZones } from './circuit';
import { districtAt, TUNNEL, type District } from './districts';
import type { KitName } from './kit';
import { facesOrrery, GLOBES, globeData, hasOrrery, ORRERY, ORRERY_Z } from './orrery';
import { InstanceList } from './pools';
import { straightWall, wallFitter, type FitWall } from './wall';

/** Plain data only: no three.js and no DOM, so the street can be tested without a browser. */

/** `zLeft` and `zRight` are metres past the start of each spacing interval. Shaders repeat this pattern. */
export const LAMP = {
  spacing: 32,
  zLeft: 8,
  zRight: 11,
  poleX: 7.15,
  headX: 4.55,
  headY: 8.6,
  intensity: 300,
} as const;

/** White lane dashes, measured from the start of a chunk. */
export const DASH = { pitch: CHUNK_LENGTH / 7, start: 0.3 * (CHUNK_LENGTH / 7), length: 3 } as const;

export const FACADE = { masonry: 0, fins: 1, grid: 2, ribbon: 3, tower: 4, industrial: 5 } as const;
export type FacadeKind = (typeof FACADE)[keyof typeof FACADE];
export const SIGN = { lightbox: 0, outline: 1, picture: 2, plain: 3 } as const;

/** Linear colours; the facade shader uses the same table to tint walls near a sign. */
export const SIGN_COLORS: readonly (readonly [number, number, number])[] = [
  /* bone      */ [1, 0.89, 0.71],
  /* cobalt    */ [0.13, 0.32, 1],
  /* pearl     */ [0.8, 0.9, 1],
  /* marigold  */ [1, 0.49, 0.03],
  /* vermilion */ [1, 0.1, 0.05],
  /* verdigris */ [0.2, 0.82, 0.74],
];
/** Shares of the art bible, section 7. Pearl is for street light and floodlights only. */
const SIGN_MIX = [0, 0, 0, 0, 0, 0, 4, 4, 4, 4, 3, 3, 3, 3, 1, 1, 1, 5, 5, 5];

/** Outlines of a sign: a plain board, a capsule, an arch, a string of discs, a pennant with a cut end. */
export const SHAPE = { board: 0, capsule: 1, arch: 2, discs: 3, pennant: 4 } as const;
const BLADES = [SHAPE.capsule, SHAPE.capsule, SHAPE.arch, SHAPE.arch, SHAPE.discs, SHAPE.discs, SHAPE.pennant, SHAPE.board];
const OVER_SHOPS = [SHAPE.capsule, SHAPE.capsule, SHAPE.board];

type Rgb = readonly [number, number, number];
/** Linear wall tints: limewash, stone, slate, bone, oxblood brick, sea green, dark brick, blue plaster. */
const SKINS: readonly (readonly [Rgb, number])[] = [
  [[0.235, 0.235, 0.225], 2],
  [[0.165, 0.17, 0.175], 0],
  [[0.095, 0.12, 0.155], 4],
  [[0.225, 0.2, 0.165], 3],
  [[0.155, 0.078, 0.062], 1],
  [[0.075, 0.145, 0.135], 7],
  [[0.12, 0.108, 0.112], 1],
  [[0.105, 0.14, 0.19], 2],
];
const METAL: Rgb = [0.055, 0.06, 0.062];
/** Old copper. */
const RUST: Rgb = [0.17, 0.085, 0.055];

export interface PlannedLight {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  /** How much it glows in the air. */
  haze: number;
}

export const GLOBE_EXTRA = 12;
export const FACADE_EXTRA = 20;
export const PART_EXTRA = 4;
export const SIGN_EXTRA = 8;
export const PERSON_EXTRA = 8;
export const MAX_SIGN_LIGHTS = 8;
export const LAMPS_PER_CHUNK = (2 * CHUNK_LENGTH) / LAMP.spacing;

/** Everything that stands in one chunk. Lists are reused, so refilling allocates nothing. */
export class ChunkPlan {
  index = Number.NaN;
  readonly facades = new InstanceList(FACADE_EXTRA);
  readonly signs = new InstanceList(SIGN_EXTRA);
  /** Without and with an umbrella. */
  readonly people = [new InstanceList(PERSON_EXTRA), new InstanceList(PERSON_EXTRA)] as const;
  readonly air = new InstanceList(PART_EXTRA);
  /** The globes of the Orrery; empty almost everywhere. */
  readonly globes = new InstanceList(GLOBE_EXTRA, GLOBES.length);
  readonly parts = new Map<KitName, InstanceList>();
  readonly lights: PlannedLight[] = Array.from({ length: MAX_SIGN_LIGHTS }, () => ({ x: 0, y: 0, z: 0, color: 0, intensity: 0, haze: 0 }));
  lightCount = 0;
  /** Parked vehicles, with s measured from the start of the chunk. */
  readonly parked: ParkedVehicle[] = [];
  /** The four lamps with real light, as x, y, z. */
  readonly lamps: number[][] = Array.from({ length: LAMPS_PER_CHUNK }, () => [0, 0, 0]);
  lampIntensity: number = LAMP.intensity;
  /** Real lengths of walls along the road of this chunk. */
  fit: FitWall = straightWall;

  clear(): void {
    this.facades.clear();
    this.signs.clear();
    for (const list of this.people) list.clear();
    this.air.clear();
    this.globes.clear();
    for (const list of this.parts.values()) list.clear();
    this.lightCount = 0;
    this.parked.length = 0;
  }

  /** `layer` -1 keeps the texture layers of the part itself. */
  part(part: KitName, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, yaw = 0, tint: Rgb = WHITE, layer = -1): void {
    // Long boxes bend with the road. Thin ones are trim on a wall and cast no shadow.
    const name = part === 'box' && sz > 4 ? (Math.max(sx, sy) > BEAM ? 'beam' : 'strip') : part;
    let list = this.parts.get(name);
    if (!list) this.parts.set(name, (list = new InstanceList(PART_EXTRA)));
    const o = list.add(x, y, z, sx, sy, sz, yaw);
    list.data[o] = tint[0];
    list.data[o + 1] = tint[1];
    list.data[o + 2] = tint[2];
    list.data[o + 3] = layer;
  }
}
const WHITE: Rgb = [1, 1, 1];
/** Metres across from which a long box is more than trim. */
const BEAM = 0.9;

interface Style {
  bay: number;
  floor: number;
  winW: number;
  winH: number;
  recess: number;
  /** Share of window openings that exist at all. */
  presence: number;
}

function style(kind: FacadeKind, rng: Rng): Style {
  const r = rng.next();
  const q = rng.next();
  switch (kind) {
    case FACADE.masonry:
      return { bay: 2.9 + r * 0.8, floor: 3.3 + q * 0.4, winW: 0.42, winH: 0.6, recess: 0.28, presence: 0.94 };
    case FACADE.fins:
      return { bay: 2.9 + r * 0.9, floor: 3.4 + q * 0.4, winW: 0.72, winH: 0.74, recess: 0.22, presence: 0.97 };
    case FACADE.grid:
      return { bay: 3.3 + r, floor: 3.4 + q * 0.3, winW: 0.8, winH: 0.76, recess: 0.6, presence: 1 };
    case FACADE.ribbon:
      return { bay: 3 + r, floor: 3.4 + q * 0.4, winW: 0.97, winH: 0.5, recess: 0.2, presence: 1 };
    case FACADE.tower:
      return { bay: 2 + r * 0.9, floor: 3.1 + q * 0.4, winW: 0.5 + r * 0.2, winH: 0.5, recess: 0.16, presence: 0.98 };
    case FACADE.industrial:
      return { bay: 3.2 + r, floor: 3.7 + q * 0.4, winW: 0.36, winH: 0.56, recess: 0.3, presence: 0.42 };
  }
}

interface Building {
  side: number;
  front: number;
  depth: number;
  z: number;
  width: number;
  height: number;
  ground: number;
  kind: FacadeKind;
  style: Style;
  skin: Rgb;
  layer: number;
  lit: number;
  seed: number;
}

/** The sign that tints a facade, in metres from the middle of its front. */
interface Glow {
  z: number;
  y: number;
  color: number;
  strength: number;
}
const NO_GLOW: Glow = { z: 0, y: 0, color: 0, strength: 0 };

function addFacade(plan: ChunkPlan, b: Building, glow: Glow): void {
  const list = plan.facades;
  const o = list.add(b.side * (b.front + b.depth / 2), b.height / 2, b.z, b.depth, b.height, b.width);
  const { style: s } = b;
  const { scale, slope } = plan.fit(b.side, b.front, b.z, b.width);
  list.data.set([s.bay, s.floor, s.winW, s.winH, b.seed, b.kind, b.lit, b.ground, ...b.skin, b.layer, glow.z, glow.y, glow.color, glow.strength, scale, slope, 0, 0], o);
  list.data[o + 5] = b.kind + s.presence * 0.5;
}

/** Turns wall-mounted parts, modelled facing +X, towards the road. */
const wallYaw = (side: number) => (side < 0 ? 0 : Math.PI);
/** Turns street parts, modelled for the right pavement. */
const walkYaw = (side: number) => (side < 0 ? Math.PI : 0);

/**
 * Fills a plan for one chunk. The result depends on the index and the rng seed only.
 * Every roll happens at every density, so the quality presets show the same city.
 */
export function planChunk(plan: ChunkPlan, index: number, rng: Rng, density: number, track?: Track): ChunkPlan {
  const steps = planSteps(plan, index, rng, density, track);
  while (!steps.next().done);
  return plan;
}

/** The same in steps, so that the work can be spread over several frames. */
export function* planSteps(plan: ChunkPlan, index: number, rng: Rng, density: number, track?: Track): Generator<void, void> {
  plan.index = index;
  plan.clear();
  plan.fit = wallFitter(track, index);
  const district = districtAt(index, track);
  streetLamps(plan);
  const zones = raceZones(track, index);
  planRace(plan, track, index, rng.fork('race'), zones, (own, x, z, yaw) => person(plan, own, x, z, 0, yaw));
  if (district.kind === 'tunnel') tunnel(plan, district, rng.fork('tunnel'));
  const square = hasOrrery(index, track);
  if (square) orrerySquare(plan, rng.fork('square'));
  yield;
  for (const side of [-1, 1]) {
    const name = side < 0 ? 'left' : 'right';
    if (district.kind === 'tunnel') continue;
    /** Free depth beside the road over a stretch of the chunk. */
    const room: Room = (z, width) => {
      if (!track) return 200;
      let least = 200;
      for (let d = -0.5; d <= 0.5; d += 0.25) least = Math.min(least, track.room(index * CHUNK_LENGTH - z + d * width, side as -1 | 1));
      return least;
    };
    if (district.kind === 'elevated') {
      skyline(plan, side, rng.fork(name), rng.fork(`towers-${name}`), density, room);
      deckEdge(plan, side, district, rng.fork(`walk-${name}`));
      if (district.since === 0) abutment(plan, side, 0, room);
      if (district.left === 0) abutment(plan, side, -CHUNK_LENGTH, room);
      continue;
    }
    // Industry thins out over its last five chunks, so downtown begins without a border.
    const industrial = district.kind === 'industrial' && rng.fork(`mix-${name}`).next() * 5 < district.left + 0.5;
    if (industrial) {
      industry(plan, side, rng.fork(name), density, room);
    } else {
      streetWall(plan, side, rng.fork(name), density, room, square ? ORRERY.setback : zones.stands(side) ? 9 : 0);
      yield;
      if (!square) towers(plan, side, rng.fork(`towers-${name}`), room);
    }
    yield;
    if (zones.stands(side)) streetLampPosts(plan, side);
    else pavement(plan, side, rng.fork(`walk-${name}`), density, industrial, zones === NO_RACE && isRoadworks(index, district), zones);
    yield;
  }
  if (district.kind !== 'tunnel' && !square) overhead(plan, index, district, rng.fork('overhead'), density, zones, facesOrrery(index, track));
}

function streetLampPosts(plan: ChunkPlan, side: number): void {
  for (let z = side < 0 ? LAMP.zLeft : LAMP.zRight; z < CHUNK_LENGTH; z += LAMP.spacing) {
    plan.part('lamp', side * LAMP.poleX, ROAD.kerbHeight, -z, 1, 1, 1, walkYaw(side));
  }
}

/** Two chunks in a row, now and then, with hoardings on both sides and scaffolding: a tighter street. */
function isRoadworks(index: number, { kind, since, left }: District): boolean {
  return (kind === 'downtown' || kind === 'industrial') && since > 8 && left > 2 && index % 13 < 2;
}

function streetLamps(plan: ChunkPlan): void {
  plan.lampIntensity = LAMP.intensity;
  plan.lamps.forEach((lamp, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    lamp[0] = side * LAMP.headX;
    lamp[1] = LAMP.headY - 0.25;
    lamp[2] = -(side < 0 ? LAMP.zLeft : LAMP.zRight) - (i >> 1) * LAMP.spacing;
  });
}

type Room = (z: number, width: number) => number;

function streetWall(plan: ChunkPlan, side: number, rng: Rng, density: number, room: Room, setback = 0): void {
  const widths = Array.from({ length: rng.chance(0.55) ? 3 : 4 }, () => rng.range(0.75, 1.35));
  // A side street needs depth for the building at its end.
  const open = rng.chance(0.28) ? rng.int(widths.length) : -1;
  const alley = room(-CHUNK_LENGTH / 2, CHUNK_LENGTH) > 38 ? open : -1;
  const alleyWidth = rng.range(4.5, 8);
  const total = widths.reduce((a, b) => a + b, 0);
  const usable = CHUNK_LENGTH - (alley >= 0 ? alleyWidth : 0);
  let z = 0;
  let lastKind = -1;
  widths.forEach((share, i) => {
    const width = (share / total) * usable;
    let kind: FacadeKind = rng.pick([FACADE.masonry, FACADE.masonry, FACADE.fins, FACADE.fins, FACADE.grid, FACADE.ribbon, FACADE.industrial, FACADE.industrial]);
    if (kind === lastKind) kind = ((kind + 1) % 4) as FacadeKind;
    lastKind = kind;
    const [skin, layer] = rng.pick(SKINS);
    const shade = rng.range(0.75, 1.25);
    const s = style(kind, rng);
    const ground = rng.range(4.3, 5.1);
    const floors = 4 + rng.int(6);
    const b: Building = {
      side,
      front: ROAD.buildingLine + setback + rng.pick([0, 0.2, 0.5, 0.9, 1.4]),
      depth: 15,
      z: z - width / 2,
      width: width - 0.04,
      height: ground + floors * s.floor + 0.9,
      ground,
      kind,
      style: s,
      skin: [skin[0] * shade, skin[1] * shade, skin[2] * shade],
      layer,
      lit: rng.chance(0.2) ? rng.range(0.4, 0.6) : rng.range(0.12, 0.34),
      seed: rng.int(4096),
    };
    b.depth = Math.min(b.depth, Math.max(3, room(b.z, width) - b.front - 1));
    dress(plan, b, floors, rng, density);
    addFacade(plan, b, signs(plan, b, rng, density));
    z -= width;
    if (i === alley) {
      sideStreet(plan, side, z - alleyWidth / 2, alleyWidth, rng, Math.max(24, ROAD.buildingLine + setback + 5));
      z -= alleyWidth;
    }
  });
}

function sideStreet(plan: ChunkPlan, side: number, z: number, width: number, rng: Rng, front: number): void {
  const [skin, layer] = rng.pick(SKINS);
  addFacade(
    plan,
    {
      side, front, depth: 12, z, width: width + 8, height: rng.range(24, 44), ground: 4.6,
      kind: FACADE.masonry, style: style(FACADE.masonry, rng), skin, layer, lit: 0.45, seed: rng.int(4096),
    },
    NO_GLOW,
  );
  const x = side * (ROAD.buildingLine + 1.5);
  plan.part('dumpster', side * 13, ROAD.kerbHeight, z + rng.range(-1, 1), 1, 1, 1, walkYaw(side));
  if (rng.chance(0.6)) plan.part('barrier', x, ROAD.kerbHeight, z, 1, 1, 1, Math.PI / 2);
  else plan.part('cabinet', x, ROAD.kerbHeight, z - width * 0.35, 1, 1, 1, walkYaw(side));
}

/** Real geometry on a facade: whatever breaks its silhouette from the road. Windows are done in the shader. */
function dress(plan: ChunkPlan, b: Building, floors: number, rng: Rng, density: number): void {
  const { side, front, z, width, height, ground, skin, layer, style: s, kind } = b;
  const yaw = wallYaw(side);
  const out = (d: number) => side * (front - d);
  const trimShade = rng.range(0.7, 1.5);
  const trim: Rgb = [skin[0] * trimShade, skin[1] * trimShade, skin[2] * trimShade];
  /** A box on the wall, `d` metres deep, centred on (y, zz). */
  const slab = (d: number, y: number, zz: number, h: number, w: number, tint = trim, l = layer) =>
    plan.part('box', out(d / 2 - 0.05), y, zz, d + 0.1, h, w, 0, tint, l);
  // Bays, shops and pipes are spaced in drawn metres, as the facade shader does it.
  const wall = plan.fit(side, front, z, width);
  const real = wall.real;
  /** A narrow one at `u` drawn metres along the wall, `w` drawn metres wide and never past its ends. */
  const post = (d: number, y: number, u: number, h: number, w: number) => {
    const zz = wall.at(Math.min(Math.max(u, w * 0.6), Math.max(w * 0.6, real - w * 0.6)));
    slab(d, y, zz, h, wall.length(zz, w));
  };

  slab(0.42, ground - 0.02, z, 0.34, width + 0.06);
  slab(0.24, ground - 0.36, z, 0.34, width);
  slab(0.5, height - 0.2, z, 0.4, width + 0.08);
  slab(0.28, height - 0.62, z, 0.45, width);
  // The parapet stands on the roof edge, so the skyline is not a row of flat boxes.
  plan.part('box', side * (front + 0.15), height + 0.35, z, 0.3, 0.7, width, 0, trim, layer);

  const bays = Math.max(1, Math.round(real / s.bay));
  const bw = real / bays;
  const bodyMid = (ground + height) / 2;
  const bodyHeight = height - ground;
  const relief = rng.next();
  if (kind === FACADE.fins) {
    const depth = 0.28 + relief * 0.4;
    for (let i = 0; i <= bays; i++) post(depth, bodyMid, i * bw, bodyHeight, 0.2);
  } else if (kind === FACADE.grid) {
    for (let i = 0; i <= bays; i++) post(0.22, bodyMid, i * bw, bodyHeight, 0.4);
    for (let j = 1; j < floors; j++) slab(0.16, ground + j * s.floor, z, 0.4, width);
  } else if (kind === FACADE.ribbon) {
    for (let j = 1; j <= floors; j++) slab(0.14, ground + j * s.floor - s.floor * 0.14, z, s.floor * 0.12, width);
  } else {
    const every = relief < 0.5 ? 2 : 3;
    for (let j = every; j < floors; j += every) slab(0.14, ground + j * s.floor, z, 0.2, width);
    for (const u of [0, real]) post(0.18, bodyMid, u, bodyHeight, 0.7);
  }
  // Shopfront piers.
  const shops = Math.max(1, Math.round(real / 4));
  for (let i = 0; i <= shops; i++) post(0.12, ground / 2, (i * real) / shops, ground - 0.5, 0.4);

  const bayZ = (bay: number) => wall.at((bay + 0.5) * bw);
  const floorY = (floor: number) => ground + floor * s.floor;
  const wallDepth = kind === FACADE.fins ? 0.5 : 0.1;

  for (let i = 0; i < 9; i++) {
    const keep = rng.next() < density * (kind === FACADE.ribbon ? 0.3 : 0.75);
    const bay = rng.int(bays);
    const floor = rng.int(floors);
    const off = rng.range(-0.2, 0.2);
    if (keep) plan.part('acUnit', out(wallDepth - 0.05), floorY(floor) + 0.42, bayZ(bay) + off, 1, 1, 1, yaw);
  }

  const balconies = rng.next();
  const stack = rng.int(bays);
  const balconyBase = rng.int(2);
  if (kind === FACADE.masonry && balconies < 0.55) {
    for (let j = balconyBase; j < floors; j++) {
      plan.part('balcony', out(0), floorY(j) + 0.1, bayZ(stack), 1, 1, 1, yaw);
      if (balconies < 0.3 && bays > 4) plan.part('balcony', out(0), floorY(j) + 0.1, bayZ((stack + 3) % bays), 1, 1, 1, yaw);
    }
  } else if ((kind === FACADE.masonry || kind === FACADE.industrial) && balconies < 0.85) {
    const zz = wall.at(Math.min(Math.max((stack + 0.5) * bw, 2), Math.max(real / 2, real - 2)));
    for (let j = 0; j < floors - 1; j++) plan.part('fireEscape', out(0), floorY(j) + 0.1, zz, 1, s.floor / 3.4, 1, yaw);
  }

  const pipes = 1 + rng.int(4);
  const pipeStart = rng.range(0.4, Math.max(0.5, real - 2.4));
  const rusty = rng.chance(0.65);
  const fromGround = rng.chance(0.6);
  for (let i = 0; i < pipes; i++) {
    const zz = wall.at(Math.min(real, pipeStart + i * 0.42));
    const y0 = fromGround ? ROAD.kerbHeight : ground + 0.2;
    const top = height - rng.range(0, 6);
    const d = rng.range(0.12, 0.26);
    const tint = rusty && i < 3 ? RUST : METAL;
    plan.part('pipe', out(0.55 + wallDepth * 0.3), y0, zz, d, top - y0, d, 0, tint, rusty ? 5 : 4);
    for (let y = y0 + 2.5; y < top; y += 5) plan.part('box', out(0.3), y, zz, 0.6, 0.07, d + 0.1, 0, METAL, 4);
  }
  const duct = rng.next();
  const ductZ = z + rng.range(-0.4, 0.4) * width;
  if (duct < 0.35) for (let y = ground + 0.6; y < height - 3; y += 3.4) plan.part('duct', out(wallDepth), y, ductZ, 1, 1, 1, yaw);
  for (let i = 0; i < 3; i++) {
    const keep = rng.next() < 0.5 * density;
    const y = floorY(rng.int(floors)) + rng.range(0.2, 0.6);
    const zz = bayZ(rng.int(bays));
    if (keep) plan.part('louvre', out(0), y, zz, 1, 1, 1, yaw);
  }

  for (let i = 0; i < shops; i++) {
    const keep = rng.next() < 0.3 * density;
    const tint = rng.pick([[0.5, 0.13, 0.08], [0.1, 0.16, 0.34], [0.5, 0.46, 0.38], [0.45, 0.27, 0.05]] as const);
    if (keep) plan.part('awning', out(0.05), 3.75, wall.at(((i + 0.5) * real) / shops), 1, 1, Math.min(1, Math.max(0.3, (real / shops - 0.5) / 3.2)), yaw, tint);
  }

  // Rooftop. Only what is near the front edge can be seen from the road.
  const roof = (min: number, max: number) => side * (front + rng.range(min, max));
  const along = () => z + rng.range(-0.35, 0.35) * width;
  const hut = rng.chance(0.4);
  const hutX = roof(2, 5);
  if (hut) plan.part('roofHut', hutX, height, along(), 1, 1, 1, yaw);
  const tank = rng.chance(0.3);
  const tankX = roof(2.2, 4);
  if (tank) plan.part('waterTank', tankX, height, along());
  for (let i = 0; i < 2; i++) {
    const unit = rng.chance(0.6 * density);
    const x = roof(1.6, 4);
    const zz = along();
    if (unit) plan.part('roofUnit', x, height, zz, 1, 1, 1, yaw);
  }
  const mast = rng.chance(0.45);
  const mastX = roof(0.8, 3);
  if (mast) plan.part('antenna', mastX, height, along(), 1, rng.range(0.7, 1.5), 1);
}

function addSign(
  plan: ChunkPlan, x: number, y: number, z: number, sx: number, sy: number, sz: number,
  build: number, color: number, seed: number, strength: number, shape: number = SHAPE.board,
): void {
  const o = plan.signs.add(x, y, z, sx, sy, sz);
  const rgb = SIGN_COLORS[color] as Rgb;
  plan.signs.data.set([...rgb, strength, seed, build, shape, 0], o);
}

function addLight(plan: ChunkPlan, x: number, y: number, z: number, color: number, intensity: number, haze = 0.5): void {
  const light = plan.lights[plan.lightCount];
  if (!light) return;
  Object.assign(light, { x, y, z, color, intensity, haze });
  plan.lightCount++;
}

/** Signs of one building. Returns the one that tints its wall most. */
function signs(plan: ChunkPlan, b: Building, rng: Rng, density: number): Glow {
  const { side, front, z, width, ground, height } = b;
  let glow = NO_GLOW;
  // Tall blades that stick out over the pavement and face the driver.
  for (let i = 0; i < 2; i++) {
    const keep = rng.next() < (i === 0 ? 0.85 : 0.35) * density;
    const color = rng.pick(SIGN_MIX);
    const w = rng.range(1.05, 1.75);
    const h = Math.min(w * rng.range(3.8, 6.2), height - ground - 2);
    const y = ground + rng.range(0.6, Math.max(0.7, Math.min(9, height - ground - h - 1)));
    const zz = z + (i === 0 ? rng.range(-0.45, 0.1) : rng.range(0.15, 0.45)) * width;
    const build = rng.chance(0.62) ? SIGN.lightbox : SIGN.outline;
    const seed = rng.int(4096);
    const strength = rng.range(0.75, 1.15);
    if (!keep) continue;
    const x = side * (front - 0.35 - w / 2);
    addSign(plan, x, y + h / 2, zz, w, h, 0.32, build, color, seed, strength, BLADES[seed % BLADES.length]);
    for (const at of [0.12, 0.88]) plan.part('box', side * (front - 0.2), y + h * at, zz, 0.5, 0.09, 0.09, 0, METAL, 4);
    addLight(plan, x, y + h / 2, zz + 0.8, color, (build === SIGN.lightbox ? 95 : 45) * strength);
    if (i === 0) glow = { z: zz - z, y: y + h / 2, color, strength: build === SIGN.lightbox ? strength : strength * 0.5 };
  }
  // Lightboxes above the shops, flat on the wall.
  const wall = plan.fit(side, front, z, width);
  const shops = Math.max(1, Math.round(wall.real / 4));
  const shopWidth = wall.real / shops;
  for (let i = 0; i < shops; i++) {
    const keep = rng.next() < 0.5 * density;
    const color = rng.pick(SIGN_MIX);
    const w = Math.min(rng.range(1.8, 3.1), Math.max(0.8, shopWidth - 0.3));
    const h = rng.range(0.6, 0.95);
    const build = rng.chance(0.75) ? SIGN.lightbox : SIGN.outline;
    const seed = rng.int(4096);
    const flag = rng.chance(0.3);
    if (!keep) continue;
    const u = (i + 0.5) * shopWidth;
    const zz = wall.at(u);
    if (flag) addSign(plan, side * (front - 0.9), 3.9, wall.at(Math.min(wall.real, u + 1.4)), 0.95, 0.95, 0.2, build, color, seed, 1, SHAPE.discs);
    else addSign(plan, side * (front - 0.22), 4.0, zz, 0.26, h, w, build, color, seed, 0.9, OVER_SHOPS[seed % OVER_SHOPS.length]);
  }
  // Now and then a large picture high on the wall.
  const picture = rng.chance(0.13);
  const pw = rng.range(5, 7);
  const ph = rng.range(6, 9);
  const seed = rng.int(4096);
  if (picture && height > 26 && width > 12) {
    const x = side * (front - 1.6);
    const y = height - ph / 2 - 3;
    const zz = z - width * 0.2;
    addSign(plan, x, y, zz, 0.3, ph, pw, SIGN.picture, 3, seed, 0.8);
    for (const dy of [-0.35, 0.35]) plan.part('box', side * (front - 0.7), y + ph * dy, zz, 1.6, 0.12, pw * 0.9, 0, METAL, 4);
    addLight(plan, side * (front - 3), y, zz, 3, 70);
  }
  return glow;
}

/** The second row: taller buildings behind the street wall, seen above it. */
function towers(plan: ChunkPlan, side: number, rng: Rng, room: Room): void {
  let z = -rng.range(0, 8);
  for (let i = 0; i < 3; i++) {
    const width = rng.range(15, 27);
    const present = rng.chance(0.8);
    const near = rng.chance(0.35);
    const front = ROAD.buildingLine + (near ? rng.range(4, 8) : rng.range(16, 34));
    const kind = rng.pick([FACADE.tower, FACADE.tower, FACADE.tower, FACADE.ribbon, FACADE.fins]);
    const s = style(kind, rng);
    const height = near ? rng.range(45, 80) : rng.range(70, 165);
    const [skin, layer] = rng.pick(SKINS);
    const b: Building = {
      side, front, depth: rng.range(16, 26), z: z - width / 2, width, height, ground: 5, kind, style: s,
      skin: [skin[0] * 0.8, skin[1] * 0.8, skin[2] * 0.85], layer, lit: rng.range(0.08, 0.24), seed: rng.int(4096),
    };
    const steps = rng.int(3);
    if (present && z - width > -CHUNK_LENGTH - 6 && front + b.depth < room(b.z, width)) {
      addFacade(plan, b, NO_GLOW);
      const tint: Rgb = [b.skin[0] * 1.2, b.skin[1] * 1.2, b.skin[2] * 1.2];
      plan.part('box', side * (front + b.depth / 2), height, b.z, b.depth + 0.8, 1.2, width + 0.8, 0, tint, layer);
      let top = height;
      for (let k = 1; k <= steps; k++) {
        const h = 6 + 8 / k;
        const shrink = 1 - k * 0.25;
        addFacade(plan, { ...b, front: front + b.depth * k * 0.125, depth: b.depth * shrink, width: width * shrink, height: top + h }, NO_GLOW);
        top += h;
      }
      plan.part('antenna', side * (front + b.depth / 2), top, b.z, 1.4, 2.6, 1.4);
      for (const c of [-1, 1]) plan.part('box', side * (front - 0.1), height / 2, b.z + c * (width / 2 - 0.5), 0.7, height, 1, 0, tint, layer);
    }
    z -= width + rng.range(-1, 5);
  }
}

const BOLLARD_PITCH = CHUNK_LENGTH / 18;
const RAIL_MODULE = 4;

/**
 * What stands right at the lane edge. Things this close carry the feeling of speed, so every chunk
 * has a regular row. No row repeats more often than every 3.5 m: at 60 frames a second, a closer
 * one would seem to stand still or run backwards below 380 km/h.
 */
function kerbLine(plan: ChunkPlan, side: number, rng: Rng, lampAt: number, roadworks: boolean, zones: RaceZones): void {
  const y = ROAD.kerbHeight;
  const kerb = (d: number) => side * (ROAD.halfWidth + d);
  const yaw = walkYaw(side);
  const roll = rng.next();
  const kind = roadworks ? 1 : roll;
  const start = rng.int(6);
  const span = 6 + rng.int(5);
  const [from, length] = roadworks ? [0, CHUNK_LENGTH / RAIL_MODULE] : [start, span];
  const missing = Array.from({ length: 18 }, () => rng.chance(0.05));
  const modules = CHUNK_LENGTH / RAIL_MODULE;
  // Bollards wherever nothing heavier stands.
  const [first, last] = kind < 0.5 ? [0, 0] : kind < 0.72 ? [0, modules] : [from, from + length];
  missing.forEach((gone, i) => {
    const z = (i + 0.5) * BOLLARD_PITCH;
    const nearLamp = Math.abs(((z - lampAt + LAMP.spacing / 2) % LAMP.spacing) - LAMP.spacing / 2) < 0.8;
    const covered = z > first * RAIL_MODULE - 1 && z < last * RAIL_MODULE + 1;
    if (!gone && !nearLamp && !covered && !zones.guarded(side, -z)) plan.part('bollard', kerb(0.55), y, -z);
  });
  const part = kind < 0.72 ? 'guardRail' : kind < 0.87 ? 'jersey' : 'hoarding';
  for (let i = first; i < last; i++) if (!zones.guarded(side, -(i + 0.5) * RAIL_MODULE)) plan.part(part, kerb(part === 'jersey' ? 0.76 : 0.52), y, -(i + 0.5) * RAIL_MODULE, 1, 1, 1, yaw);
  if (roadworks) {
    for (let i = 0; i < modules; i++) for (const up of [0, 4, 8]) {
      if (missing[(i * 3 + up) % 18]) continue;
      plan.part('scaffold', side * ROAD.buildingLine, y + up, -(i + 0.5) * RAIL_MODULE, 1, 1, 1, wallYaw(side));
    }
  }
  if (kind >= 0.72) {
    // Cones lead up to it, behind the kerb: the player would drive through them on the road.
    for (let i = 1; i <= 4; i++) {
      const z = first * RAIL_MODULE - i * 3.6;
      if (z > 0 && !zones.bend(-z)) plan.part('cone', kerb(0.25), y, -z);
    }
  }
}

const typeOf = (name: string) => TRAFFIC_SPECS.findIndex((spec) => spec.name === name);
const PARKED_DOWNTOWN = ['sedan', 'taxi', 'coupe', 'tuner', 'suv', 'suv', 'van'].map(typeOf);
const PARKED_INDUSTRY = ['van', 'parcelvan', 'truck', 'suv', 'rustbucket'].map(typeOf);

/** A row of vehicles that have settled on the pavement, right behind the kerb. Returns the metres it takes up. */
function parkedRow(plan: ChunkPlan, side: number, rng: Rng, lampAt: number, industrial: boolean): readonly [number, number] | null {
  const present = rng.chance(0.55);
  const start = rng.range(2, 34);
  const count = 2 + rng.int(4);
  let at = start;
  for (let i = 0; i < count; i++) {
    const type = rng.pick(industrial ? PARKED_INDUSTRY : PARKED_DOWNTOWN);
    const { length, width, hoverHeight } = TRAFFIC_SPECS[type]!;
    const gap = rng.range(0.8, 2.6);
    const lean = rng.range(-0.03, 0.03);
    const variant = rng.next();
    // Lamp posts stand in the same strip: move on past them.
    const post = Math.round((at + length / 2 - lampAt) / LAMP.spacing) * LAMP.spacing + lampAt;
    if (at < post + 0.7 && at + length > post - 0.7) at = post + 0.7;
    if (at + length > CHUNK_LENGTH - 1) break;
    if (present) {
      plan.parked.push({
        s: at + length / 2,
        x: side * (ROAD.halfWidth + 0.75 + width / 2),
        y: ROAD.kerbHeight - hoverHeight * 0.7,
        yaw: lean,
        type,
        variant,
      });
    }
    at += length + gap;
  }
  return present ? [start, at] : null;
}

/** Small lit banners on the lamp posts, always at the same height. */
function banners(plan: ChunkPlan, side: number, rng: Rng, lampAt: number, density: number): void {
  const keep = rng.next() < 0.42 * density;
  const color = rng.pick(SIGN_MIX);
  const seed = rng.int(4096);
  if (!keep) return;
  for (let z = lampAt; z < CHUNK_LENGTH; z += LAMP.spacing) {
    const x = side * (LAMP.poleX + 0.55);
    addSign(plan, x, 5, -z, 0.72, 2.3, 0.08, SIGN.lightbox, color, seed, 0.6, SHAPE.pennant);
    for (const y of [3.95, 6.05]) plan.part('box', side * (LAMP.poleX + 0.4), y, -z, 0.8, 0.05, 0.05, 0, METAL, 4);
  }
}

function pavement(plan: ChunkPlan, side: number, rng: Rng, density: number, industrial: boolean, roadworks: boolean, zones: RaceZones): void {
  const y = ROAD.kerbHeight;
  const yaw = walkYaw(side);
  const kerb = (d: number) => side * (ROAD.halfWidth + d);
  const lampAt = side < 0 ? LAMP.zLeft : LAMP.zRight;
  streetLampPosts(plan, side);
  kerbLine(plan, side, rng, lampAt, roadworks, zones);
  banners(plan, side, rng, lampAt, industrial || roadworks ? 0 : density);
  const taken = roadworks || zones.bend(0) || zones.bend(-CHUNK_LENGTH / 2) || zones.bend(-CHUNK_LENGTH) ? null : parkedRow(plan, side, rng.fork('parked'), lampAt, industrial);
  const free = (z: number) => !zones.guarded(side, z) && (!taken || -z < taken[0] - 3 || -z > taken[1] + 3);
  /** Stretches of the walking line that something stands in, in metres from the start of the chunk. */
  const blocked: [number, number][] = taken ? [[taken[0] - 1, taken[1] + 1]] : [];
  // One larger object per third of the chunk, then small ones against the wall.
  for (let i = 0; i < 3; i++) {
    const keep = rng.next() < 0.75 * density;
    const roll = rng.next();
    const z = -((i + 0.5) * CHUNK_LENGTH) / 3 + rng.range(-5, 5);
    const tint = rng.pick([[1, 1, 1], [1.1, 0.95, 0.8], [0.8, 1, 1.1]] as const);
    if (!keep || roadworks || !free(z)) continue;
    if (industrial) {
      if (roll < 0.4) plan.part('barrier', kerb(1.2), y, z, 1, 1, 1, Math.PI / 2);
      else if (roll < 0.6) plan.part('container', kerb(2.2), y, z, 0.9, 0.95, 0.9, 0, rng.fork(`box-${i}`).pick(CONTAINERS));
    } else if (roll < 0.4) plan.part('adPanel', kerb(1.7), y, z, 1, 1, 1, 0, tint);
    else if (roll < 0.55) {
      plan.part('shelter', kerb(1.75), y, z, 1, 1, 1, yaw);
      blocked.push([-z - 2.6, -z + 2.6]);
      const waiting = rng.fork('waiting', i);
      for (let k = waiting.int(4); k > 0; k--) person(plan, waiting, kerb(waiting.range(1.1, 1.7)), z + waiting.range(-1.8, 1.8), 0, side * Math.PI / 2);
    } else if (roll < 0.68) {
      plan.part('kiosk', kerb(2.2), y, z, 1, 1, 1, yaw);
      blocked.push([-z - 1.8, -z + 1.8]);
      const buying = rng.fork('buying', i);
      for (let k = buying.int(3); k > 0; k--) person(plan, buying, kerb(0.75), z + buying.range(-0.9, 0.9), 0, side * -Math.PI / 2);
    }
    else if (roll < 0.84) plan.part('treePlanter', kerb(1.6), y, z, 1, 1, 1, rng.range(0, 6));
    else plan.part('barrier', kerb(1.2), y, z, 1, 1, 1, Math.PI / 2);
  }
  for (let i = 0; i < 8; i++) {
    const keep = rng.next() < 0.7 * density;
    const name = rng.pick(['bin', 'cabinet', 'cabinet', 'newsbox', 'standpipe', 'dumpster', 'bin'] as const);
    const z = -rng.range(1, CHUNK_LENGTH - 1);
    if (keep && free(z) && name === 'dumpster') blocked.push([-z - 1.5, -z + 1.5]);
    if (keep && free(z)) plan.part(name, kerb(name === 'dumpster' ? 2.6 : 2.95), y, z, 1, 1, 1, yaw);
  }
  walkers(plan, side, rng.fork('walkers'), blocked, density * (industrial ? 0.25 : roadworks ? 0 : 1));
  steam(plan, side, rng.fork('steam'), density);
}

const COATS: readonly Rgb[] = [
  [0.025, 0.027, 0.032], [0.045, 0.05, 0.06], [0.09, 0.075, 0.055], [0.03, 0.05, 0.075], [0.14, 0.13, 0.11],
  [0.05, 0.06, 0.045], [0.16, 0.035, 0.025], [0.3, 0.2, 0.03], [0.02, 0.022, 0.025], [0.07, 0.065, 0.06],
];

/** `walk` is how far the person goes to each side of z; 0 stands still, facing `yaw`. */
function person(plan: ChunkPlan, rng: Rng, x: number, z: number, walk: number, yaw: number, phase = 0, pace = 0): void {
  const coat = rng.pick(COATS);
  const size = rng.range(0.9, 1.06);
  const list = plan.people[rng.chance(0.55) ? 1 : 0];
  const o = list.add(x, ROAD.kerbHeight, z, size * rng.range(0.95, 1.15), size, size, yaw);
  list.data.set([phase, walk, pace, rng.next(), ...coat, rng.range(0.015, 0.07)], o);
}

/** People walk in the free stretches between shelters, kiosks and parked vehicles, at least 1.9 m behind the kerb. */
function walkers(plan: ChunkPlan, side: number, rng: Rng, blocked: [number, number][], density: number): void {
  const rolls = Array.from({ length: 9 }, () => ({ keep: rng.next(), seed: rng.int(4096), at: rng.next() }));
  let from = 0.5;
  const free: [number, number][] = [];
  for (const [a, b] of [...blocked].sort((p, q) => p[0] - q[0]).concat([[CHUNK_LENGTH - 0.5, CHUNK_LENGTH]])) {
    if (a - from > 5) free.push([from, a]);
    from = Math.max(from, b);
  }
  if (free.length === 0) return;
  const crowd = free.map(() => 0);
  for (const { keep, seed, at } of rolls) {
    if (keep > density * 0.8) continue;
    const spot = seed % free.length;
    const [a, b] = free[spot]!;
    // One group for every 6 m, so nobody walks through anybody all the time.
    if (++crowd[spot]! > Math.ceil((b - a) / 6)) continue;
    const own = rng.fork('person', seed);
    const half = Math.min((b - a) / 2, own.range(4, 14));
    const middle = a + half + at * (b - a - 2 * half);
    const x = side * (ROAD.halfWidth + own.range(1.95, 2.65));
    const pair = own.chance(0.3);
    const [phase, pace] = [own.next(), own.range(1.1, 1.7)];
    person(plan, own.fork('a'), x, -middle, half, 0, phase, pace);
    // A companion keeps the same pace, one step to the side.
    if (pair) person(plan, own.fork('b'), x - side * 0.62, -middle, half, 0, phase, pace);
  }
}

/** Steam from some gully grates and wall vents, and drips from awnings. */
function steam(plan: ChunkPlan, side: number, rng: Rng, density: number): void {
  const add = (kind: number, x: number, y: number, z: number, w: number, h: number) => {
    const o = plan.air.add(x, y, z, 1, 1, 1);
    plan.air.data.set([kind, rng.next(), w, h], o);
  };
  for (let i = 0; i < CHUNK_LENGTH / 16; i++) {
    const keep = rng.next() < 0.2 * density;
    const [w, h] = [rng.range(1.8, 3), rng.range(3, 5.5)];
    // The grates of the road shader lie in the middle of every 16 m.
    if (keep) add(0, side * 6.24, 0.02, -(i * 16 + 8), w, h);
  }
  const vents = plan.parts.get('louvre');
  const awnings = plan.parts.get('awning');
  for (const [list, kind] of [[vents, 0], [awnings, 1]] as const) {
    for (let i = 0; list && i < list.count; i++) {
      const at = i * list.stride + 12;
      const [x, y, z] = [list.data[at]!, list.data[at + 1]!, list.data[at + 2]!];
      if (x * side < 0) continue;
      const keep = rng.next() < (kind === 0 ? 0.45 : 0.7) * density;
      if (!keep) continue;
      if (kind === 0) add(0, x - side * 0.5, y - 0.2, z, 1.5, 2.6);
      else add(1, x - side * 1.12, 0.2, z, 3.1 * list.data[at - 2]! , 2.9);
    }
  }
}
function overhead(plan: ChunkPlan, index: number, { kind }: District, rng: Rng, density: number, zones: RaceZones, openSky = false): void {
  const gantryZ = -rng.range(20, 44);
  const bridgeZ = -rng.range(8, 56);
  // Something heavy passes overhead in every chunk: gantry, footbridge, gantry, pipes.
  const phase = ((index % 4) + 4) % 4;
  const lift = rng.range(0, 3);
  const strings = rng.chance(0.3);
  if (kind === 'elevated') {
    if (phase % 2 === 0) directionSigns(plan, gantryZ, rng.fork('directions'));
    return;
  }
  if (kind === 'industrial') {
    // Gantry, pipes, conveyor, and then open sky for a while.
    if (phase === 0) plan.part('gantry', 0, 0, gantryZ);
    else if (phase === 1) plan.part('pipeBridge', 0, lift * 0.6, bridgeZ);
    else if (phase === 2) plan.part('conveyor', 0, 0, bridgeZ, 1, 1, 1, lift < 1.5 ? 0 : Math.PI);
  } else {
    // The start has a gantry of its own.
    if (phase % 2 === 0 && !zones.stands(1)) plan.part('gantry', 0, 0, gantryZ);
    if (openSky) return;
    if (phase === 1) plan.part('footbridge', 0, lift, bridgeZ);
    if (phase === 3) plan.part('pipeBridge', 0, lift * 0.5, bridgeZ);
    if (strings) for (let i = 0; i < 3; i++) plan.part('lightString', 0, 9.5, -(i + 0.5) * (CHUNK_LENGTH / 3), 1.05);
  }  for (let i = 0; i < 4; i++) {
    const keep = rng.next() < density * 0.8;
    const y = rng.range(11, 21);
    const z = -((i + 0.5) * CHUNK_LENGTH) / 4 + rng.range(-6, 6);
    const yaw = rng.range(-0.3, 0.3);
    if (keep) plan.part('cables', 0, y, z, 1.08, rng.range(0.8, 1.6), 1, yaw);
  }
}

/** The open square around the Orrery: paving, trees and people, and nothing over the road but the landmark itself. */
function orrerySquare(plan: ChunkPlan, rng: Rng): void {
  plan.part('orrery', 0, 0, ORRERY_Z);
  for (const globe of GLOBES) {
    const o = plan.globes.add(0, ORRERY.centre, ORRERY_Z, globe.size, globe.size, globe.size);
    plan.globes.data.set(globeData(globe), o);
  }
  const edge = ROAD.buildingLine + ORRERY.setback + 3;
  for (const side of [-1, 1]) {
    plan.part('box', side * (ROAD.buildingLine + 0.2 + edge) / 2, 0.06, -CHUNK_LENGTH / 2, edge - ROAD.buildingLine - 0.2, 0.28, CHUNK_LENGTH, 0, [0.24, 0.235, 0.22], 3);
    // The light of the globes on the road, without a glow of its own in the air.
    addLight(plan, side * 7, 11, ORRERY_Z + 3, 2, 170, 0);
    for (const z of [8, 20, 44, 56]) plan.part('treePlanter', side * 14, 0.2, -z, 1.2, 1.2, 1.2, rng.range(0, 6));
    for (const z of [14, 50]) plan.part('adPanel', side * 12.2, 0.2, -z);
    for (let i = 0; i < 6; i++) plan.part('bollard', side * 23, 0.2, -(7 + i * 10));
    for (let i = 0; i < 5; i++) person(plan, rng.fork(`visitor${side}`, i), side * rng.range(11.5, 13), -rng.range(10, 54), 0, (side * Math.PI) / 2);
  }
}

/* ---------- Tunnel ---------- */

const LININGS: readonly Rgb[] = [[1, 1, 1], [1.05, 0.98, 0.86], [0.86, 0.98, 1.02], [0.95, 1.02, 0.9]];

function tunnel(plan: ChunkPlan, { since, left }: District, rng: Rng): void {
  const sections = CHUNK_LENGTH / TUNNEL.section;
  // Linings are renewed a stretch at a time, so no two stretches have quite the same shade.
  const lining = rng.fork('lining');
  const hue = lining.pick(LININGS);
  for (let i = 0; i < sections; i++) {
    const worn = lining.chance(0.12) ? 0.72 : lining.range(0.9, 1.08);
    plan.part('tunnelSection', 0, 0, -(i + 0.5) * TUNNEL.section, 1, 1, 1, 0, [hue[0] * worn, hue[1] * worn, hue[2] * worn]);
  }
  const wall = (part: KitName, side: number, y: number, section: number) =>
    plan.part(part, side * TUNNEL.wall, y, -(section + 0.5) * TUNNEL.section, 1, 1, 1, wallYaw(side));
  const near = since % 2 === 0 ? 1 : -1;
  wall('exitDoor', near, 0, 2);
  wall('sosPoint', -near, 0, 5);
  for (const side of [-1, 1]) wall('louvre', side, 2.1, side === near ? 6 : 1);
  if (since % 2 === 0) plan.part('laneSignal', 0, 0, -CHUNK_LENGTH / 2 - 0.5);
  else {
    addSign(plan, 0, 6, -CHUNK_LENGTH / 2 - 0.5, 5.6, 0.8, 0.16, SIGN.outline, lining.pick([0, 2, 3]), lining.int(4096), 0.8);
    addLight(plan, 0, 5.7, -CHUNK_LENGTH / 2 + 1, 2, 30);
  }
  if (since > 0) for (const z of since % 2 === 0 ? [-12, -52] : [-12]) plan.part('jetFan', 0, 0, z);
  plan.lampIntensity = 90;
  plan.lamps.forEach((lamp, i) => {
    lamp[0] = i % 2 === 0 ? -TUNNEL.lampX : TUNNEL.lampX;
    lamp[1] = TUNNEL.lampY - 0.4;
    lamp[2] = -(i + 0.25) * (CHUNK_LENGTH / LAMPS_PER_CHUNK);
  });
  for (const [present, z, yaw] of [[since === 0, 0, 0], [left === 0, -CHUNK_LENGTH, Math.PI]] as const) {
    if (!present) continue;
    plan.part('tunnelPortal', 0, 0, z, 1, 1, 1, yaw);
    // The block the road runs under. Only its end can be seen, so it needs no depth.
    const [skin, layer] = rng.pick(SKINS);
    const s = style(FACADE.grid, rng);
    const depth = 14;
    const o = plan.facades.add(0, 9.4 + 22, z + (yaw === 0 ? -depth / 2 : depth / 2), 52, 44, depth);
    plan.facades.data.set([s.bay, s.floor, s.winW, s.winH, rng.int(4096), FACADE.grid + 0.5, 0.3, 0, ...skin, layer, 0, 0, 0, 0, 1, 0, 0, 0], o);
    const face = z + (yaw === 0 ? 0.6 : -0.6);
    for (const x of [-15, 15]) addSign(plan, x, 17, face, 1.8, 9, 0.4, SIGN.outline, x < 0 ? 0 : 3, rng.int(4096), 1);
    addSign(plan, 0, 8.45, face, 7, 1.1, 0.3, SIGN.lightbox, 0, rng.int(4096), 0.8);
    addLight(plan, 0, 8.2, z + (yaw === 0 ? 2 : -2), 0, 90);
  }
}

/* ---------- Elevated road ---------- */

/** How far the city lies below the elevated deck. */
const DROP = 13;

/** Moves everything planned since the marks were taken. */
function shiftSince(plan: ChunkPlan, marks: ReturnType<typeof mark>, dx: number, dy: number): void {
  const move = (list: InstanceList, from: number) => {
    for (let i = from; i < list.count; i++) {
      const o = i * list.stride;
      list.data[o + 12]! += dx;
      list.data[o + 13]! += dy;
    }
  };
  move(plan.facades, marks.facades);
  move(plan.signs, marks.signs);
  for (const [name, list] of plan.parts) move(list, marks.parts.get(name) ?? 0);
  for (let i = marks.lights; i < plan.lightCount; i++) {
    plan.lights[i]!.x += dx;
    plan.lights[i]!.y += dy;
  }
}

const mark = (plan: ChunkPlan) => ({
  facades: plan.facades.count,
  signs: plan.signs.count,
  parts: new Map([...plan.parts].map(([name, list]) => [name, list.count] as const)),
  lights: plan.lightCount,
});

/** Beside the elevated road: the street wall further away and lower, with large signs on the roofs. */
function skyline(plan: ChunkPlan, side: number, rng: Rng, towerRng: Rng, density: number, room: Room): void {
  const marks = mark(plan);
  // Moved outwards afterwards, so that much less room is left.
  const nearer: Room = (z, width) => room(z, width) - 9;
  const { fit } = plan;
  plan.fit = (s, front, z, width) => fit(s, front + 7, z, width);
  streetWall(plan, side, rng, density, nearer);
  towers(plan, side, towerRng, nearer);
  plan.fit = fit;
  const away = rng.range(5, 9);
  shiftSince(plan, marks, side * away, -DROP);
  for (let i = 0; i < 2; i++) {
    const keep = rng.chance(0.55);
    const w = rng.range(5, 8);
    const color = rng.pick(SIGN_MIX);
    const build = rng.pick([SIGN.lightbox, SIGN.outline, SIGN.outline, SIGN.picture]);
    const seed = rng.int(4096);
    const y = rng.range(6, 11);
    const z = -((i + 0.5) * CHUNK_LENGTH) / 2 + rng.range(-10, 10);
    if (!keep) continue;
    const x = side * (ROAD.buildingLine + 1.5 + w / 2);
    const h = build === SIGN.picture ? w * 0.7 : w * 0.3;
    addSign(plan, x, y, z, w, h, 0.4, build, color, seed, 0.9);
    // One post from the ground below.
    plan.part('box', x, (y - h / 2 - DROP) / 2, z - 0.4, 0.5, y - h / 2 + DROP, 0.5, 0, METAL, 4);
    addLight(plan, x, y, z + 1, build === SIGN.picture ? 3 : color, 80);
  }
  const far = Math.min(190, room(-CHUNK_LENGTH / 2, CHUNK_LENGTH) - 2);
  plan.part('box', side * (far + 7) / 2, -DROP - 0.5, -CHUNK_LENGTH / 2, far - 7, 1, CHUNK_LENGTH, 0, [0.05, 0.05, 0.05], 0);
  // The deck is high enough to look over the first rows, so the city goes on behind them.
  const behind = towerRng.fork('far');
  for (let i = 0; i < 2; i++) {
    const width = behind.range(20, 30);
    const front = behind.range(84, 140);
    const kind = behind.pick([FACADE.tower, FACADE.tower, FACADE.ribbon, FACADE.grid]);
    const s = style(kind, behind);
    const [skin, layer] = behind.pick(SKINS);
    const height = behind.range(48, 150);
    const b: Building = { side, front, depth: 24, z: -(i + 0.5) * (CHUNK_LENGTH / 2), width, height, ground: 5, kind, style: s, skin, layer, lit: behind.range(0.14, 0.34), seed: behind.int(4096) };
    if (front + b.depth > far) continue;
    const from = mark(plan);
    addFacade(plan, b, NO_GLOW);
    plan.part('antenna', side * (front + 12), height, b.z, 1.4, 2.6, 1.4);
    shiftSince(plan, from, 0, -DROP);
  }
}

/** Where the elevated road meets the ground: a retaining wall across the drop, with a parapet on top. */
function abutment(plan: ChunkPlan, side: number, z: number, room: Room): void {
  const [from, to] = [ROAD.halfWidth + 1.1, Math.min(60, room(z, 8) - 1)];
  const tint: Rgb = [0.2, 0.195, 0.18];
  const wall = (x: number, y: number, dz: number, sx: number, sy: number, sz: number) => plan.part('box', side * x, y, z + dz, sx, sy, sz, 0, tint, 0);
  wall((from + to) / 2, -DROP / 2, 0, to - from, DROP, 0.8);
  for (let x = from + 1; x < to; x += 6) wall(x, -DROP / 2, 0, 0.8, DROP, 1.4);
  wall((from + ROAD.buildingLine) / 2, 0.6, 0, ROAD.buildingLine - from + 0.4, 1.2, 0.35);
}

function deckEdge(plan: ChunkPlan, side: number, { since, left }: District, rng: Rng): void {
  const y = ROAD.kerbHeight;
  const yaw = walkYaw(side);
  // Noise barriers for a few chunks at a time, on alternating sides, then an open view again.
  const walled = since > 1 && left > 1 && (since % 6 === 3 || since % 6 === 4) === side < 0 && since % 6 > 1;
  for (let i = 0; i < CHUNK_LENGTH / RAIL_MODULE; i++) {
    const z = -(i + 0.5) * RAIL_MODULE;
    plan.part('parapet', side * (ROAD.halfWidth + 0.32), y, z, 1, 1, 1, yaw);
    if (walled) plan.part('noiseWall', side * (ROAD.halfWidth + 0.5), y, z, 1, 1, 1, yaw);
  }
  const lampAt = side < 0 ? LAMP.zLeft : LAMP.zRight;
  for (let z = lampAt; z < CHUNK_LENGTH; z += LAMP.spacing) plan.part('lamp', side * LAMP.poleX, y, -z, 1, 1, 1, yaw);
  const crane = rng.chance(0.16);
  if (crane) plan.part('crane', side * rng.range(32, 44), -DROP, -rng.range(8, 56), 1, 1.15, 1, rng.range(0, 6));
}

function directionSigns(plan: ChunkPlan, z: number, rng: Rng): void {
  plan.part('signGantry', 0, 0, z);
  for (const x of ROAD.lanes) {
    const build = rng.chance(0.5) ? SIGN.outline : SIGN.lightbox;
    addSign(plan, x, 6.9, z + 0.55, 3.2, 1.5, 0.16, build, rng.pick([0, 2, 2, 5]), rng.int(4096), 0.75);
  }
  addLight(plan, 0, 6.4, z + 2, 2, 60);
}

/* ---------- Industry ---------- */

/** Added to the lit share of a building without shops; the facade shader reads it back. */
const WORKS = 2;

const CONTAINERS: readonly Rgb[] = [
  [0.5, 0.16, 0.1], [0.14, 0.26, 0.34], [0.5, 0.34, 0.12], [0.2, 0.3, 0.22], [0.42, 0.42, 0.4],
];

/** Low sheds, yards behind fences, silos and chimneys: more sky and fewer signs than downtown. */
function industry(plan: ChunkPlan, side: number, rng: Rng, density: number, room: Room): void {
  let z = 0;
  const first = rng.range(26, 38);
  for (const width of [first, CHUNK_LENGTH - first]) {
    const free = room(z - width / 2, width);
    if (rng.chance(0.58) || free < 40) shed(plan, side, z - width / 2, width, rng, density, free);
    else yard(plan, side, z - width / 2, width, rng);
    z -= width;
  }
  // Something tall in the second row.
  const roll = rng.next();
  const at = -rng.range(6, 58);
  const far = side * rng.range(32, 46);
  const open = room(at, 10) > 50;
  if (open && roll < 0.35) plan.part('chimney', far, 0, at, 1, rng.range(0.9, 1.35), 1);
  else if (open && roll < 0.5) plan.part('crane', far, 0, at, 1, 0.9, 1, rng.range(0, 6));
  const tower = rng.chance(0.3);
  const s = style(FACADE.tower, rng);
  const [skin, layer] = rng.pick(SKINS);
  const height = rng.range(45, 95);
  if (tower && room(-CHUNK_LENGTH / 2, 24) > 80) {
    addFacade(plan, {
      side, front: 58, depth: 20, z: -CHUNK_LENGTH / 2, width: 24, height, ground: 5, kind: FACADE.tower,
      style: s, skin, layer, lit: 0.15, seed: rng.int(4096),
    }, NO_GLOW);
  }
}

function shed(plan: ChunkPlan, side: number, z: number, width: number, rng: Rng, density: number, free: number): void {
  const kind = rng.pick([FACADE.industrial, FACADE.industrial, FACADE.grid, FACADE.masonry]);
  const base = style(kind, rng);
  const floors = 1 + rng.int(3);
  const layer = rng.pick([6, 6, 1, 1, 7, 0]);
  const tint = rng.pick([[0.16, 0.17, 0.17], [0.17, 0.13, 0.11], [0.1, 0.14, 0.16], [0.2, 0.17, 0.12]] as const);
  const ground = rng.range(4.8, 5.8);
  const b: Building = {
    side, front: ROAD.buildingLine + rng.range(0, 1.5), depth: 22, z, width: width - 0.3, height: ground + floors * base.floor + 1,
    ground, kind, style: base, skin: tint, layer, lit: WORKS + rng.range(0.1, 0.4), seed: rng.int(4096),
  };
  b.depth = Math.min(b.depth, Math.max(3, free - b.front - 1));
  dress(plan, b, floors, rng, density);
  // One tall sign at most.
  const sign = rng.next() < 0.45;
  const color = rng.pick(SIGN_MIX);
  const seed = rng.int(4096);
  if (sign) {
    const x = side * (b.front - 1);
    addSign(plan, x, 7.2, z + width * 0.3, 1.3, 4.2, 0.3, SIGN.outline, color, seed, 1);
    addLight(plan, x, 7.2, z + width * 0.3 + 0.8, color, 50);
  }
  addFacade(plan, b, sign ? { z: width * 0.3, y: 7.2, color, strength: 0.5 } : NO_GLOW);
  shedRoof(plan, b, tint, rng.fork('roof'));
  // A canopy over the loading doors.
  const dock = rng.fork('dock');
  if (dock.chance(0.45)) {
    const [w, zz] = [width * dock.range(0.35, 0.6), z + width * dock.range(-0.15, 0.15)];
    plan.part('box', side * (b.front - 1), ground - 0.5, zz, 2.1, 0.22, w, 0, METAL, 6);
    plan.part('lightStrip', side * (b.front - 0.9), ground - 0.67, zz, 0.3, 0.1, w * 0.8, 0, SIGN_COLORS[dock.pick([0, 2])]);
  }
}

/** What stands on a shed. Four kinds, so that neighbours seldom have the same outline. */
function shedRoof(plan: ChunkPlan, b: Building, tint: Rgb, rng: Rng): void {
  const { side, z, width, height, front, depth } = b;
  const x = side * (front + 1 + depth / 3);
  const kind = rng.int(4);
  if (kind === 0) {
    // Saw-tooth roof lights.
    const teeth = Math.floor(width / 6);
    for (let i = 0; i < teeth; i++) plan.part('box', x, height + 0.9, z - width / 2 + (i + 0.5) * (width / teeth), depth * 0.6, 1.8, 0.4, 0, tint, 6);
  } else if (kind === 1) {
    // A raised lantern with a lit band along the ridge.
    plan.part('box', x, height + 1.1, z, depth * 0.35, 2.2, width * 0.8, 0, tint, 6);
    const [r, g, bl] = SIGN_COLORS[rng.pick([0, 2, 3])]!;
    plan.part('lightStrip', side * (front + 1 + depth * 0.155), height + 1.2, z, 0.1, 0.7, width * 0.72, 0, [r * 0.45, g * 0.45, bl * 0.45]);
  } else if (kind === 2) {
    // Filters and stacks.
    for (let i = 0; i < 3; i++) {
      const at = z + (i - 1) * width * 0.28;
      plan.part('roofUnit', side * (front + 2.5), height, at, 1.5, 1.5, 1.5, wallYaw(side));
      plan.part('pipe', side * (front + 4.2), height, at + 1.4, 0.8, rng.range(3, 6.5), 0.8, 0, RUST, 5);
    }
  } else {
    // A taller part at one end.
    const end = rng.chance(0.5) ? 1 : -1;
    const [w, h] = [width * 0.3, rng.range(4, 8)];
    plan.part('box', x, height + h / 2, z + end * (width - w) / 2, depth * 0.62, h, w, 0, [tint[0] * 1.2, tint[1] * 1.2, tint[2] * 1.2], 6);
    plan.part('waterTank', side * (front + 3), height, z - end * width * 0.25);
  }
}

function yard(plan: ChunkPlan, side: number, z: number, width: number, rng: Rng): void {
  const y = ROAD.kerbHeight;
  const x = (d: number) => side * (ROAD.buildingLine + d);
  for (let i = 0; i < Math.floor(width / RAIL_MODULE); i++) {
    plan.part('fence', x(0.1), y, z + width / 2 - (i + 0.5) * RAIL_MODULE, 1, 1, 1, walkYaw(side));
  }
  const kind = rng.next();
  const own = rng.fork('yard');
  const back = z - width / 2;
  // Something small behind every fence, and a hut at some of the gates.
  if (own.chance(0.5)) plan.part('gatehouse', x(1.9), y, back + 2.4, 1, 1, 1, walkYaw(side));
  for (let i = own.int(3); i > 0; i--) plan.part('pallets', x(own.range(1.4, 2)), y, z + own.range(-0.05, 0.4) * width, 1, 1, 1, own.chance(0.5) ? 0 : Math.PI);
  if (kind < 0.18) {
    // A process plant: pipe racks with columns behind them.
    for (let i = 0; i < Math.floor((width - 2) / 8); i++) plan.part('pipeRack', x(4.4), y, back + 5 + i * 8);
    for (let i = 0; i < Math.floor(width / 9); i++) {
      const [r, h] = [own.range(1.2, 2.6), own.range(9, 21)];
      plan.part('pipe', x(9.5), y, back + 5 + i * 8.6, r, h, r, 0, own.pick([RUST, METAL, [0.2, 0.2, 0.18]] as const), 4);
      addSign(plan, x(9.5), h + 0.4, back + 5 + i * 8.6, 0.25, 0.25, 0.25, SIGN.plain, 4, 1, 1);
    }
  } else if (kind < 0.36) {
    // Scrap and gravel in open bays, with a crane over them.
    for (let i = 0; i <= Math.floor(width / 7); i++) plan.part('box', x(7.5), y + 1.3, back + 1 + i * 6.8, 7, 2.6, 0.5, 0, [0.2, 0.195, 0.18], 0);
    plan.part('box', x(11), y + 1.3, z, 0.5, 2.6, width - 2, 0, [0.2, 0.195, 0.18], 0);
    for (let i = 0; i < Math.floor(width / 7); i++) {
      const tint = own.pick([[0.13, 0.07, 0.04], [0.16, 0.15, 0.13], [0.05, 0.05, 0.05]] as const);
      const at = back + 4.4 + i * 6.8;
      for (const [w, h] of [[5.4, 0.7], [3.9, 1.4], [2.3, 2]] as const) plan.part('box', x(8), y + h / 2, at, w, h, w, own.range(-0.3, 0.3), tint, 5);
    }
  } else if (kind < 0.6) {
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < Math.floor(width / 7); i++) {
        const stack = rng.int(4);
        for (let k = 0; k < stack; k++) {
          plan.part('container', x(3 + row * 3), y + k * 2.62, z - width / 2 + 3.6 + i * 6.9, 1, 1, 1, 0, rng.pick(CONTAINERS));
        }
      }
    }
  } else if (kind < 0.8) {
    for (let i = 0; i < Math.floor(width / 7); i++) plan.part('silo', x(6), y, z - width / 2 + 4 + i * 6.6, 1, rng.range(0.85, 1.3), 1, walkYaw(side));
  } else {
    for (let i = 0; i < Math.floor(width / 13); i++) plan.part('tank', x(8), y, z - width / 2 + 7 + i * 12.5, 1, rng.range(0.8, 1.3), 1);
  }
  // A plain shed closes the yard at the back.
  const [skin, layer] = rng.pick(SKINS);
  const s = style(FACADE.industrial, rng);
  addFacade(plan, {
    side, front: 26, depth: 12, z, width: width - 0.5, height: rng.range(11, 20), ground: 5, kind: FACADE.industrial,
    style: s, skin, layer, lit: WORKS + 0.3, seed: rng.int(4096),
  }, NO_GLOW);
  // Floodlight on a mast, inside the fence.
  plan.part('pipe', x(1), y, z, 0.18, 11, 0.18, 0, METAL, 4);
  addSign(plan, x(0.8), 11, z, 1.6, 0.5, 0.3, SIGN.plain, 2, 1, 1);
  addLight(plan, x(0.4), 10.6, z, 2, 160);
}