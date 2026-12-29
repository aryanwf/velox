import {
  AdditiveBlending, BoxGeometry, BufferAttribute, Color, CylinderGeometry, DoubleSide, PlaneGeometry, type BufferGeometry, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rng } from '../../core/rng';
import { speedCameras } from '../../core/speedCameras';
import { LAYER } from '../../core/stages';
import type { Track } from '../../core/track';
import type { GameContext, ParkedVehicle, SurfaceExtension } from '../../core/types';
import { around, bindHighway, lightCode, NOISE, withoutPool, type HighwayUniforms } from './glsl';
import { LapProps, type Prop } from './lapProps';
import { CAMERA } from './cameras';
import type { Ground } from './ground';
import { LapStrip, type StripPlan } from './lapStrip';
import { DECK_TOP, levelled, onRamp, railOpen, SERVICE_HALF, sheet, slipGeometry, type Junction } from './ramps';
import { FORECOURT_GLOW, forecourt, forecourtSurface, parkAtServices, placeServices, servicesAt } from './service';
import { Oncoming } from './oncoming';
import {
  bridgeTower, inTunnel, onRiver, portalBoxes, RIVER, TOWERS, TUBE_GLOW, TUBE_SURFACE, tubes, TUNNEL, tunnelLid, tunnelTube, valleyGeometry, valleyPlace,
} from './landmarks';
import { LAMP, LAMPLIGHT, VIEW, type CrossSection } from './section';
import { LooseCones } from './looseCones';
import { arrowBoard, coneGeometry, shoulderProps, warningPlate } from './shoulder';
import { cameraPlate, servicesBoard, signAtlas, SIGN_COLORS, SIGN_GRID, SIGN_SIZE, SIGNS } from './signs';
import { groundHeight, type GroundAt } from './terrain';

const STEEL = 0x5d6468;
const DARK = 0x23282b;
const HEATHER = Number.parseInt(SIGN_COLORS.heather.slice(1), 16);
/** Painted steel of the sign arches. */
const SLATE = 0x4a4152;
const CONCRETE = 0x8b8a84;
const SNOW = 0xc3ccd8;
/** Clearance under a bridge, metres. */
const DECK = 6.4;

/** Anything solid beside the road, coloured per vertex and lit by the same lamps as the road. */
const propExtension = (c: CrossSection, uniforms: HighwayUniforms, key = 'prop', surface = '', glow = ''): SurfaceExtension => ({
  key: `highway-${key}`,
  ownLights: true,
  patch(shader) {
    bindHighway(shader, uniforms);
    shader.fragmentShader = `${NOISE}\n${lightCode(c)}\n${around(
      around(withoutPool(shader.fragmentShader), 'color_fragment', '', surface),
      'emissivemap_fragment',
      // Render multiplies this by the vertex colour, which the surface colour already contains.
      /* glsl */ `
      vec3 hwGloss = vec3(0.0);
      vec3 hwN = nsrStraighten(transpose(mat3(viewMatrix)) * normal);
      vec3 hwAlbedo = diffuseColor.rgb;
      #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
        hwAlbedo /= max(vColor.rgb, vec3(0.01));
      #endif
      totalEmissiveRadiance += 0.3183 * hwAlbedo * (hwCars(vNsrStraight) * 0.5
        + hwLamps(vNsrStraight, hwN, normalize(nsrStraighten(cameraPosition - vNsrWorld)), 14.0, hwGloss));
      ${glow}`,
    )}`;
  },
});

/** Noise wall: concrete posts every 4 m, planks between them, a base course, and snow blown against the foot. */
const WALL = /* glsl */ `
float wallS = hwLap(vNsrStraight.z);
float wallW = max(max(abs(dFdx(vNsrStraight.z)), abs(dFdy(vNsrStraight.z))), 0.004);
float wallH = max(max(abs(dFdx(vNsrStraight.y)), abs(dFdy(vNsrStraight.y))), 0.004);
float wallPost = hwStripe(wallS, 4.0, 0.26, wallW);
float wallBase = 1.0 - smoothstep(0.55 - wallH, 0.55 + wallH, vNsrStraight.y);
float wallGap = hwStripe(vNsrStraight.y + 0.02, 0.3, 0.035, wallH);
float wallTone = hwHash(vec2(floor(wallS / 4.0), floor(vNsrStraight.y / 0.3)));
float wallAge = hwFbm(vec2(wallS * 0.35, vNsrStraight.y * 1.4));
vec3 wallConcrete = vec3(0.25, 0.245, 0.23) * mix(0.7, 1.15, wallAge);
diffuseColor.rgb *= mix(0.75, 1.2, wallTone) * mix(0.75, 1.15, wallAge) * (1.0 - 0.7 * wallGap);
diffuseColor.rgb = mix(diffuseColor.rgb, wallConcrete, max(wallPost, wallBase));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.66, 0.73), smoothstep(0.1, -0.15, vNsrStraight.y - 0.7 * hwNoise(vec2(wallS * 0.21, 4.0)))
  + smoothstep(3.55, 3.75, vNsrStraight.y) * smoothstep(0.35, 0.6, hwNoise(vec2(wallS * 0.5, 9.0))));
`;

/** Floodlights at the foot of the bridge towers. */
const TOWER_GLOW = 'totalEmissiveRadiance += hwAlbedo * vec3(1.0, 0.78, 0.5) * uHwLamps * 1.2 * exp(-max(vNsrStraight.y, 0.0) / 34.0) * smoothstep(-6.0, 4.0, vNsrStraight.y);';

/** Cones and boards at works: their white throws headlights back, and the orange stands out a little by itself. */
const CONE_GLOW = 'totalEmissiveRadiance += hwAlbedo * (0.25 + 0.9 * step(0.5, hwAlbedo.g));';

/** Light sources seen from afar: they never get smaller than about a pixel, only dimmer. */
const glowExtension = (uniforms: HighwayUniforms, always = false, flashing = false): SurfaceExtension => ({
  // Some burn by day as well, when render turns everything else that shines off.
  key: flashing ? 'highway-glow-flashing' : always ? 'highway-glow-always' : 'highway-glow',
  ownLights: always,
  patch(shader) {
    shader.uniforms['uHwLamps'] = uniforms.uHwLamps;
    shader.vertexShader = `varying vec2 vGlow;\nvarying float vShare;\n${around(shader.vertexShader, 'begin_vertex', '', /* glsl */ `
      float glowFar = abs(cameraPosition.z - (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z);
      float glowSize = max(1.0, glowFar * 0.006);
      transformed.xy *= glowSize;
      vGlow = position.xy / 0.55;
      vShare = exp(-glowFar / 1500.0) / pow(glowSize, 0.75);`)}`;
    shader.fragmentShader = `varying vec2 vGlow;\nvarying float vShare;\nuniform float uHwLamps;\n${around(
      shader.fragmentShader,
      'emissivemap_fragment',
      /* glsl */ `
      float glowR = dot(vGlow, vGlow);
      if (glowR > 1.0) discard;
      diffuseColor = vec4(0.0, 0.0, 0.0, 1.0);
      totalEmissiveRadiance = vec3((exp(-glowR * 26.0) * 14.0 + 0.5 * pow(1.0 - glowR, 3.0)) * vShare * ${always ? '1.0' : 'uHwLamps'});
      ${flashing ? 'totalEmissiveRadiance *= step(fract(uTime * 1.5), 0.5);' : ''}`,
    )}`;
  },
});

function paint(geometry: BufferGeometry, hex: number): BufferGeometry {
  const color = new Color(hex);
  const count = geometry.getAttribute('position').count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) color.toArray(data, i * 3);
  geometry.setAttribute('color', new BufferAttribute(data, 3));
  return geometry;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) =>
  paint(new BoxGeometry(w, h, d).translate(x, y, z), hex);
const post = (bottom: number, top: number, height: number, x: number, y: number, z: number, hex: number, sides = 8) =>
  paint(new CylinderGeometry(top, bottom, height, sides).translate(x, y + height / 2, z), hex);
const merge = (parts: BufferGeometry[]) => mergeGeometries(parts)!;

/** Mast whose arms rise towards the lamps like wings. They reach out by `arms` metres, negative to the left. */
function lampPost(arms: readonly number[]): BufferGeometry {
  const parts = [post(0.15, 0.06, LAMP.height - 0.7, 0, -0.6, 0, STEEL), post(0.24, 0.17, 1.3, 0, -0.5, 0, DARK, 6)];
  for (const arm of arms) {
    const side = Math.sign(arm);
    const reach = Math.abs(arm) - 0.55;
    // Two straight pieces, the outer one flatter, end in a long thin lamp.
    const pieces = [[0, -1.5, reach * 0.45, -0.45], [reach * 0.45, -0.45, reach, 0.1]] as const;
    for (const [x0, y0, x1, y1] of pieces) {
      const piece = new BoxGeometry(Math.hypot(x1 - x0, y1 - y0) + 0.05, 0.1, 0.12).rotateZ(side * Math.atan2(y1 - y0, x1 - x0));
      parts.push(paint(piece.translate((side * (x0 + x1)) / 2, LAMP.height + (y0 + y1) / 2, 0), STEEL));
    }
    parts.push(box(1.5, 0.07, 0.24, arm - side * 0.1, LAMP.height + 0.1, 0, DARK));
  }
  return merge(parts);
}

/** A shallow arch from the median to the outer verge, over one carriageway. x = 0 is its middle; signs hang in front of it. */
function gantry(width: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const half = width / 2;
  const height = (x: number) => 9.1 - 2 * (x / half) ** 2;
  const steps = 14;
  for (let i = 0; i < steps; i++) {
    const [x0, x1] = [-half + (width * i) / steps, -half + (width * (i + 1)) / steps];
    const [y0, y1] = [height(x0), height(x1)];
    const turn = Math.atan2(y1 - y0, x1 - x0);
    const long = Math.hypot(x1 - x0, y1 - y0) + 0.06;
    const at = [(x0 + x1) / 2, (y0 + y1) / 2] as const;
    parts.push(paint(new BoxGeometry(long, 0.42, 0.5).rotateZ(turn).translate(at[0], at[1], 0), SLATE));
    parts.push(paint(new BoxGeometry(long, 0.05, 0.54).rotateZ(turn).translate(at[0], at[1] + 0.23, 0), SNOW));
  }
  // The legs widen towards the ground.
  for (const side of [-1, 1]) parts.push(post(0.42, 0.24, 7.9, side * half, -0.6, 0, SLATE, 6), post(0.62, 0.55, 0.9, side * half, -0.5, 0, CONCRETE, 6));
  // A tie that carries the panels.
  parts.push(box(width - 0.4, 0.12, 0.12, 0, 6.72, 0.02, SLATE));
  for (const x of [-0.6, -0.2, 0.2, 0.6]) parts.push(box(0.07, height(x * half) - 6.72, 0.07, x * half, (height(x * half) + 6.72) / 2, 0.02, SLATE));
  return merge(parts);
}

/** A road over the motorway: beams, deck, parapets, columns in the median and beyond both shoulders, and its embankments. */
function overpass(c: CrossSection): BufferGeometry {
  const left = c.farEdge - 30;
  const right = c.rightMost + 30;
  const width = right - left;
  const middle = (left + right) / 2;
  const parts = [
    box(width, 0.45, 12, middle, DECK + 1.5, 0, CONCRETE),
    box(width, 1, 0.3, middle, DECK + 2.1, 6, CONCRETE),
    box(width, 1, 0.3, middle, DECK + 2.1, -6, CONCRETE),
    box(width, 0.1, 0.34, middle, DECK + 2.64, 6, SNOW),
    box(width, 0.05, 11, middle, DECK + 1.74, 0, SNOW),
    box(width + 80, 0.08, 7, middle, DECK_TOP, 0, 0x2b2e31),
  ];
  for (const z of [-4.5, -1.5, 1.5, 4.5]) parts.push(box(width, 1.3, 0.7, middle, DECK + 0.65, z, CONCRETE));
  for (const x of [c.median, c.rightMost + 4.5, c.farEdge - 4.5]) {
    parts.push(box(1.5, 0.9, 11.5, x, DECK - 0.35, 0, CONCRETE));
    for (const z of [-3.8, 0, 3.8]) parts.push(post(0.55, 0.55, DECK + 1.5, x, -1.5, z, CONCRETE, 14));
  }
  for (const [end, side] of [[right, 1], [left, -1]] as const) {
    // An embankment: wide at the foot, sloping down towards the motorway.
    const bank = new BoxGeometry(44, DECK + 5, 12, 6, 3, 1);
    const at = bank.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      const down = 0.5 - at.getY(i) / (DECK + 5);
      at.setXYZ(i, end + side * 16 + at.getX(i) - (at.getX(i) * side < -21 ? side * down * 14 : 0), at.getY(i) + (DECK + 5) / 2 - 3.4, at.getZ(i) * (1 + 3.2 * down));
    }
    bank.computeVertexNormals();
    parts.push(paint(bank, SNOW));
  }
  return merge(parts);
}

/** Seen across the median at night, so an outline is enough. The front faces the player. */
function oncomingCar(): BufferGeometry {
  const cabin = new BoxGeometry(1.5, 0.52, 2.3).translate(0, 1.14, -0.25);
  const at = cabin.getAttribute('position');
  for (let i = 0; i < at.count; i++) if (at.getY(i) > 1.2) at.setXYZ(i, at.getX(i) * 0.82, at.getY(i), -0.25 + (at.getZ(i) + 0.25) * 0.6);
  cabin.computeVertexNormals();
  const parts = [box(1.82, 0.56, 4.5, 0, 0.62, 0, 0xffffff), paint(cabin, 0x1a2026), box(1.5, 0.16, 0.05, 0, 0.45, 2.26, 0x14171a)];
  for (const x of [-0.8, 0.8]) for (const z of [-1.4, 1.4]) parts.push(box(0.22, 0.62, 0.62, x, 0.31, z, 0x090a0b));
  return merge(parts);
}
function oncomingTruck(): BufferGeometry {
  const parts = [
    box(2.4, 2.4, 2.2, 0, 1.9, 4.4, 0xffffff), box(2.1, 0.8, 0.05, 0, 2.35, 5.52, 0x10151a), box(2.5, 2.9, 8.6, 0, 2.55, -1.2, 0xb4b7b8),
    box(2.5, 0.08, 8.6, 0, 4.02, -1.2, SNOW),
  ];
  for (const x of [-1.05, 1.05]) for (const z of [4.3, -2.6, -3.9]) parts.push(box(0.3, 1, 1, x, 0.5, z, 0x090a0b));
  return merge(parts);
}

const CANOPY = { width: 16, length: 32, height: 5.4 } as const;
/** Roof over the pumps, on six columns. */
function canopy(): BufferGeometry {
  const { width, length, height } = CANOPY;
  const parts = [box(width, 0.9, length, 0, height + 0.45, 0, 0xc9cdd0), box(width, 0.12, length, 0, height + 0.96, 0, SNOW)];
  for (const x of [-4.5, 4.5]) for (const z of [-11, 0, 11]) {
    parts.push(box(0.4, height, 0.4, x, height / 2, z, STEEL), box(1.5, 0.18, 6, x, 0.09, z, CONCRETE), box(0.7, 1.7, 0.9, x, 0.95, z + 1.6, 0x2a2f34), box(0.7, 1.7, 0.9, x, 0.95, z - 1.6, 0x2a2f34));
  }
  return merge(parts);
}
function canopyLight(): BufferGeometry {
  const { width, length, height } = CANOPY;
  const parts = [box(width + 0.06, 0.28, length + 0.06, 0, height + 0.3, 0, HEATHER)];
  for (const x of [-4.5, 0, 4.5]) for (const z of [-12, -4, 4, 12]) parts.push(box(1.1, 0.05, 1.1, x, height - 0.02, z, 0xffffff));
  return merge(parts);
}
/** Shop and restaurant. The front faces the pumps, towards -x. */
function shop(): BufferGeometry {
  return merge([
    box(13, 4.8, 34, 0, 2.4, 0, 0x6d6a64), box(14.6, 0.5, 35.4, -0.4, 4.95, 0, 0x30353a), box(14.4, 0.14, 35.2, -0.4, 5.26, 0, SNOW),
    box(4, 1.3, 5, 2, 5.7, 8, STEEL), box(2.4, 0.9, 2.4, 1, 5.6, -7, STEEL),
  ]);
}
function shopLight(): BufferGeometry {
  const parts = [box(0.08, 0.5, 33, -7.75, 4.95, 0, HEATHER)];
  for (let z = -15; z <= 15; z += 2.5) parts.push(box(0.08, 2.9, 2.25, -6.55, 1.75, z, z > 6 ? 0x9a5a24 : 0xb58a52));
  for (let z = -12; z <= 12; z += 6) parts.push(box(2.6, 1.1, 0.08, -2 + (z % 4), 2.6, 17.05, 0x7a5a34));
  return merge(parts);
}

/** Post on the verge and an arm with one camera over each lane. x = 0 is the post, `edge` the edge of the road. */
function cameraGantry(edge: number, lanes: readonly number[]): BufferGeometry {
  const at = (x: number) => x - edge - CAMERA.post;
  const reach = at(lanes[0]! - 0.6);
  const parts = [
    post(0.2, 0.15, CAMERA.arm + 1, 0, -0.6, 0, STEEL, 12),
    box(0.7, 0.5, 0.7, 0, 0.1, 0, CONCRETE),
    box(-reach, 0.24, 0.2, reach / 2, CAMERA.arm, 0, STEEL),
    box(-reach, 0.05, 0.24, reach / 2, CAMERA.arm + 0.14, 0, SNOW),
    box(0.5, 1.1, 0.36, 0.05, 1.5, 0.24, 0x8d9497),
  ];
  const stay = new BoxGeometry(5.2, 0.09, 0.09).rotateZ(-0.15).translate(-2.55, CAMERA.arm + 0.55, 0);
  parts.push(paint(stay, STEEL));
  for (const lane of lanes) {
    const x = at(lane);
    // The back, which the driver sees coming, has the colour of the exit signs; the lens looks after the car.
    parts.push(
      box(0.5, 0.42, 0.8, x, CAMERA.housing, 0, 0xc9ced0), box(0.52, 0.44, 0.1, x, CAMERA.housing, 0.42, 0xe8b98a),
      box(0.56, 0.05, 1, x, CAMERA.housing + 0.24, -0.04, 0x2a2f33), box(0.1, 0.3, 0.1, x, CAMERA.housing + 0.33, 0, STEEL),
      box(0.22, 0.22, 0.06, x - 0.08, CAMERA.housing, -0.42, 0x0a0c0e),
    );
  }
  return merge(parts);
}

/** 0..1, how far a noise wall has risen here. */
function noiseWallAt(lap: number, s: number, side: -1 | 1): number {
  const turn = (s / lap) * Math.PI * 2;
  const t = Math.sin(turn * 9 + (side > 0 ? 0 : 2)) + 0.5 * Math.sin(turn * 5 + 1);
  return Math.min(1, Math.max(0, (t - 1.02) * 12));
}

/** One colour for each plan of a strip, which the shared material reads per vertex. */
function fill(strip: LapStrip, hex: readonly number[]): LapStrip {
  const { geometry } = strip.mesh;
  geometry.deleteAttribute('aRoad');
  const colors = hex.map((value) => new Color(value));
  const data = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < data.length / 3; i++) colors[strip.planOf(i)]!.toArray(data, i * 3);
  geometry.setAttribute('color', new BufferAttribute(data, 3));
  return strip;
}

/** Everything that stands along the lap. */
export function createRoadside(ctx: GameContext, track: Track, c: CrossSection, uniforms: HighwayUniforms, rng: Rng, list: readonly Junction[], ground: Ground, groundAt: GroundAt): { readonly parts: (LapProps | LapStrip)[]; readonly cones: LooseCones; readonly oncoming: Oncoming; readonly bridges: readonly number[]; /** Distances within the lap. */
  readonly parked: readonly ParkedVehicle[];
  /** For lights that burn by day as well. */
  readonly flash: Material } {
  const { surfaces, scene } = ctx;
  const solid = surfaces.standard({ roughness: 0.75, vertexColors: true }, 'none', propExtension(c, uniforms), 'rigid');
  const lining = surfaces.standard({ roughness: 0.6, vertexColors: true, side: DoubleSide }, 'none', propExtension(c, uniforms), 'road');
  const panels = surfaces.standard({ roughness: 0.8, vertexColors: true, side: DoubleSide }, 'none', propExtension(c, uniforms, 'wall', WALL), 'road');
  const glowing = (always: boolean, flashing = false) => surfaces.standard(
    { color: 0, emissive: 0xffffff, roughness: 1, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false },
    'none', glowExtension(uniforms, always, flashing), 'rigid',
  );
  const glow = glowing(false);
  const out: (LapProps | LapStrip)[] = [];
  const props = (name: string, reach: number, geometry: BufferGeometry, material: Material, placed: readonly Prop[], layer: number = LAYER.DETAIL_NO_REFLECT, length = 0) => {
    const made = new LapProps(scene, c.lap, reach, geometry, material, layer, placed, name, length);
    out.push(made);
    return made;
  };

  const lights: Prop[] = [];
  const warm = new Color(...LAMPLIGHT.median);
  const cool = new Color(...LAMPLIGHT.verge);
  const twins: Prop[] = [];
  const singles: Prop[] = [];
  const lamps = Math.round(c.lap / c.lampSpacing);
  for (let i = 0; i < lamps; i++) {
    const s = i * c.lampSpacing;
    const buried = inTunnel(s, 6);
    if (!buried) twins.push({ s, x: c.median });
    for (const side of buried ? [] : [-1, 1]) lights.push({ s, x: c.median + side * LAMP.medianArm, y: LAMP.height, color: warm });
    const between = s + c.lampSpacing / 2;
    if (inTunnel(between, 6)) continue;
    // On the bridge the posts stand on its ledge.
    const pole = onRiver(between) ? track.edge(between, 1) + 4 : c.vergeLamp + LAMP.vergeArm;
    const free = !onRamp(list, between, pole);
    if (free) singles.push({ s: between, x: pole });
    singles.push({ s: between, x: c.farLamp - LAMP.vergeArm, yaw: Math.PI });
    if (free) lights.push({ s: between, x: pole - LAMP.vergeArm, y: LAMP.height, color: cool });
    lights.push({ s: between, x: c.farLamp, y: LAMP.height, color: cool });
  }
  props('twin-lamps', VIEW.ahead, lampPost([-LAMP.medianArm, LAMP.medianArm]), solid, twins, LAYER.DETAIL);
  props('verge-lamps', VIEW.ahead, lampPost([-LAMP.vergeArm]), solid, singles, LAYER.DETAIL);

  const markers: Prop[] = [];
  const railPosts: Prop[] = [];
  const reflector = new Color(0.5, 0.52, 0.55);
  for (let s = 0; s < c.lap; s += 4) {
    const open = railOpen(list, track, s);
    if (!open) railPosts.push({ s, x: track.edge(s, 1) + 0.72 });
    railPosts.push({ s, x: c.farEdge - 0.72 });
    if (s % 48 !== 0 || open || inTunnel(s, 4)) continue;
    markers.push({ s, x: track.edge(s, 1) + 1.15 });
    lights.push({ s: s - 0.1, x: track.edge(s, 1) + 1.15, y: 0.98, scale: 0.2, color: reflector });
  }
  props('rail-posts', 380, box(0.1, 1, 0.14, 0, 0.25, 0, STEEL), solid, railPosts);
  props('markers', 700, merge([box(0.12, 1.1, 0.1, 0, 0.5, 0, 0xc9ccca), box(0.125, 0.2, 0.105, 0, 0.92, 0, 0x8a5f9a)]), solid, markers);

  // W-beam rails: a zigzag from the bottom up, as distance towards the road and height.
  const beam = [[0, 0.42], [0.07, 0.47], [0.07, 0.53], [0, 0.58], [0.07, 0.63], [0.07, 0.69], [0, 0.74]] as const;
  const wallOutline = [[0, -0.6], [0.12, 3.6], [0.4, 4.2]] as const;
  const sides = [1, -1] as const;
  const edgeOf = (side: 1 | -1) => (s: number) => (side > 0 ? track.edge(s, 1) : c.farEdge);
  const rails = sides.map((side): StripPlan => {
    const edge = edgeOf(side);
    return {
      step: 8,
      columns: beam.length,
      hard: true,
      point(s, column, p) {
        const [inwards, y] = beam[column]!;
        p.x = edge(s) + side * (0.6 - inwards);
        p.y = side > 0 && railOpen(list, track, s) ? y - 2 : y;
      },
    };
  });
  // Where there is no wall it runs below the ground.
  const noiseWalls = sides.map((side): StripPlan => {
    const edge = edgeOf(side);
    return {
      step: 8,
      columns: wallOutline.length,
      hard: true,
      point(s, column, p) {
        const [outwards, y] = wallOutline[column]!;
        p.x = edge(s) + side * (3.1 + outwards);
        p.y = y - 9 * (1 - noiseWallAt(c.lap, s, side) * ((side > 0 && levelled(list, s) > 0) || onRiver(s, 60) || inTunnel(s, 110) ? 0 : 1));
      },
    };
  });
  // Both sides of the road at once.
  out.push(fill(new LapStrip(scene, c.lap, VIEW, rails, lining, LAYER.DETAIL_NO_REFLECT, false), [0x7d858a, 0x7d858a]));
  out.push(fill(new LapStrip(scene, c.lap, VIEW, noiseWalls, panels, LAYER.DETAIL_NO_REFLECT), [0x8a8f78, 0x8f8571]));

  // Signs: well ahead of each ramp lane and where it opens, and about every 1.4 km in between.
  const span = c.rightMost + 1.3 - c.median;
  const gantryX = c.median + span / 2;
  const places: { s: number; exit: boolean }[] = [];
  for (let s = 700; s < c.lap - 200; s += 1400) places.push({ s, exit: false });
  for (const { opens } of list) places.push({ s: opens - 620, exit: true }, { s: opens + 60, exit: true });
  const cameras = speedCameras(track.id);
  const nearCamera = (s: number, room: number) => cameras.some((at) => Math.abs(at - s) < room);
  const inTheWay = (s: number) =>
    nearCamera(s, 160) ||
    // Nothing stands across the view of the bridge on the way to it.
    (s > RIVER.from - 750 && s < RIVER.to + 40) || inTunnel(s, 60) ||
    onRamp(list, s, c.rightMost + 1.3, 1.5) || places.some((q) => q.exit && Math.abs(q.s - s) < 500) || list.some((j) => Math.abs(j.middle - s) < 200);
  const kept = places.filter((p) => p.exit || !inTheWay(p.s)).sort((a, b) => a.s - b.s);
  const signs: Prop[][] = SIGNS.map(() => []);
  const gantries: Prop[] = [];
  const backs: Prop[] = [];
  const farMiddle = (c.median + c.farEdge - 1.3) / 2;
  let through = 0;
  let exits = 0;
  for (const { s, exit } of kept) {
    gantries.push({ s, x: gantryX });
    signs[through++ % 4]!.push({ s: s - 0.62, x: -3.6, y: 7.5 });
    if (exit) signs[4 + ((exits++ >> 1) % 4)]!.push({ s: s - 0.62, x: 6.2, y: 7.5 });
    // The other carriageway has its own; we see their backs.
    if (nearCamera(s + 310, 60) || onRiver(s + 310, 40) || inTunnel(s + 310, 60)) continue;
    gantries.push({ s: s + 310, x: farMiddle, scale: [(c.median - c.farEdge + 1.3) / span, 1, 1] });
    for (const x of [farMiddle - 4.4, farMiddle + 4.6]) backs.push({ s: s + 310.62, x, y: 7.5 });
  }
  props('gantries', VIEW.ahead, gantry(span), solid, gantries, LAYER.DETAIL);
  props('sign-backs', 1200, box(SIGN_SIZE.width, SIGN_SIZE.height, 0.12, 0, 0, 0, DARK), solid, backs, LAYER.DETAIL);
  const atlas = signAtlas();
  // Lit from within by day as well: with the sun behind them they could not be read.
  const lit = surfaces.standard({ map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.5 }, 'none', { key: 'highway-sign', ownLights: true, patch: () => {} }, 'rigid');
  signs.forEach((list, i) => {
    const plate = new PlaneGeometry(SIGN_SIZE.width, SIGN_SIZE.height);
    const uv = plate.getAttribute('uv');
    const row = Math.floor(i / SIGN_GRID.columns);
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, ((i % SIGN_GRID.columns) + uv.getX(k)) / SIGN_GRID.columns, 1 - (row + 1 - uv.getY(k)) / SIGN_GRID.rows);
    }
    props('signs', VIEW.ahead, plate, lit, list, LAYER.DETAIL);
  });

  const bridges: Prop[] = [];
  const across = (at: number) => {
    bridges.push({ s: at, x: 0 });
    for (let x = c.farEdge - 24; x < c.rightMost + 28; x += 26) lights.push({ s: at, x, y: DECK + 8, color: warm, scale: 0.8 });
  };
  for (const { middle, service } of list) if (!service) across(middle);
  for (let s = 1650; s < c.lap - 300; s += rng.range(2300, 3300)) {
    // Clear of the gantries, so that signs stay readable.
    let at = Math.round(s / 8) * 8;
    while (gantries.some((g) => Math.abs(g.s - at) < 130)) at += 40;
    if (!nearCamera(at, 160) && !onRiver(at, 260) && !inTunnel(at, 260) && !list.some((j) => Math.abs(j.middle - at) < 900)) across(at);
  }
  props('bridges', VIEW.ahead, overpass(c), solid, bridges, LAYER.DETAIL);

  // Farms and villages: windows and yard lamps scattered over the slopes.
  const window = new Color(1, 0.68, 0.34);
  for (let i = 0; i < c.lap / 420; i++) {
    const middle = rng.range(0, c.lap);
    const side = rng.chance(0.5) ? 1 : -1;
    for (let n = rng.int(9) + 3; n > 0; n--) {
      const s = middle + rng.range(-60, 60);
      const off = rng.range(95, 175);
      if ((side > 0 && levelled(list, s) > 0) || onRiver(s, 20) || inTunnel(s, 80)) continue;
      const edge = side > 0 ? track.edge(s, 1) : c.farEdge;
      const y = groundHeight(groundAt, s, side, off) + rng.range(1.5, 5);
      lights.push({ s, x: edge + side * off, y, color: rng.chance(0.75) ? window : cool, scale: rng.range(0.35, 0.7) });
    }
  }

  // Ramps. They are closed for the night, which spares the player an invisible wall where the rail is open.
  const boards: Prop[] = [];
  const amber = new Color(1, 0.5, 0.06);
  for (const { exit, entry } of list) {
    for (const slip of [exit, entry]) {
      const { road, banks } = slipGeometry(track, slip);
      const place = [{ s: slip.from, x: 0 }];
      const length = slip.to - slip.from;
      props('ramp', VIEW.ahead, road, ground.road, place, LAYER.GROUND, length);
      for (const bank of banks) props('ramp-bank', VIEW.ahead, bank, ground.verge, place, LAYER.GROUND, length);
      let n = 0;
      for (let s = slip.from; s < slip.to; s += 2.1) {
        if (!railOpen(list, track, s)) continue;
        const x = track.edge(s, 1) + 0.75;
        boards.push({ s, x, color: new Color(n % 2 ? 0xd8dad8 : 0xb3200f) });
        if (n++ % 4 === 0) lights.push({ s: s - 0.1, x, y: 1.15, scale: 0.42, color: amber });
      }
    }
  }
  props('ramp-boards', 700, merge([box(0.5, 0.35, 2, 0, 0.17, 0, 0xffffff), box(0.28, 0.55, 2, 0, 0.6, 0, 0xffffff)]), solid, boards);

  const parked: ParkedVehicle[] = [];
  const shapes = { car: oncomingCar(), truck: oncomingTruck(), lamp: new PlaneGeometry(1.1, 1.1) };
  for (const junction of list.filter((j) => j.service)) {
    const at = servicesAt(junction, c);
    const lot = surfaces.standard({ roughness: 0.85 }, 'none', propExtension(c, uniforms, 'forecourt', forecourtSurface(at), FORECOURT_GLOW));
    props('forecourt', VIEW.ahead, forecourt(at), lot, [{ s: at.s - SERVICE_HALF - 2, x: 0 }], LAYER.GROUND, SERVICE_HALF * 2 + 4);
    const placed = placeServices(at, cool);
    lights.push(...placed.lights);
    props('services-canopy', VIEW.ahead, canopy(), solid, placed.canopy, LAYER.DETAIL);
    props('services-shop', VIEW.ahead, shop(), solid, placed.shop, LAYER.DETAIL);
    const shining = surfaces.standard({ color: 0, emissive: 0xffffff, emissiveIntensity: 1.6, vertexColors: true }, 'none', undefined, 'rigid');
    props('services-canopy-light', VIEW.ahead, canopyLight(), shining, placed.canopy, LAYER.DETAIL);
    props('services-shop-light', VIEW.ahead, shopLight(), shining, placed.shop, LAYER.DETAIL);
    const face = servicesBoard();
    const pylon = surfaces.standard({ map: face, emissiveMap: face, emissive: 0xffffff, emissiveIntensity: 0.9, side: DoubleSide }, 'none', undefined, 'rigid');
    props('services-pylon', VIEW.ahead, new PlaneGeometry(3.2, 12.8).translate(0, 8, 0), pylon, placed.pylon, LAYER.DETAIL);
    props('services-lamps', VIEW.ahead, post(0.12, 0.08, 10.2, 0, -0.3, 0, STEEL), solid, placed.lampPosts);
    parked.push(...parkAtServices(at, rng.fork('services-parked')));
  }

  // The river bridge: two towers with their cables, a parapet along the ledge, and the valley beyond.
  const { tower, cables } = bridgeTower(track, c);
  const steel = surfaces.standard({ roughness: 0.55, vertexColors: true }, 'none', propExtension(c, uniforms, 'tower', '', TOWER_GLOW), 'road');
  const towers = TOWERS.at.map((s) => ({ s, x: 0 }));
  props('bridge-towers', VIEW.ahead, merge(tower.map((part) => paint(part, 0x9aa3a8))), steel, towers, LAYER.DETAIL, TOWERS.reach);
  props('bridge-cables', 1500, merge(cables.map((part) => paint(part, 0xc8d0d4))), steel, towers, LAYER.DETAIL_NO_REFLECT, TOWERS.reach);
  const beacon = new Color(1, 0.05, 0.03);
  for (const s of TOWERS.at) {
    const inwards = 0.33 * ((track.edge(s, 1) - c.farEdge) / 2 + 3.9);
    for (const x of [c.farEdge - 3.9 + inwards, track.edge(s, 1) + 3.9 - inwards]) lights.push({ s: s - 1.4, x, y: TOWERS.height + 1, color: beacon, scale: 1.7 });
  }
  const stations = Array.from({ length: (RIVER.to - RIVER.from) / 8 + 1 }, (_, i) => RIVER.from + i * 8);
  for (const side of [1, -1] as const) {
    const at = (s: number, off: number) => (side > 0 ? track.edge(s, 1) + off : c.farEdge - off);
    const outline = [[4.3, -0.05], [4.32, 1.05], [4.62, 1.05], [4.64, -2.2]] as const;
    const parapet = sheet(stations.map((s) => ({ s, line: outline.map(([off, y]) => ({ x: at(s, off), y, a: 0 })) })), 0);
    parapet.deleteAttribute('aRoad');
    props('bridge-parapet', VIEW.ahead, paint(parapet, CONCRETE), lining, [{ s: RIVER.from, x: 0 }], LAYER.DETAIL_NO_REFLECT, RIVER.to - RIVER.from);
    props('valley', VIEW.ahead, valleyGeometry(track, c, side, groundAt).translate(0, 0, 620), ground.land, [{ s: valleyPlace, x: 0 }], LAYER.GROUND, 700);
  }

  // Speed cameras, each announced by a plate well ahead of it; for the one after the tunnel that is before its mouth.
  if (cameras.length > 0) {
    const edge = track.edge(cameras[0]!, 1);
    props('cameras', VIEW.ahead, cameraGantry(edge, track.lanes(cameras[0]!)), solid, cameras.map((s) => ({ s, x: edge + CAMERA.post })), LAYER.DETAIL);
    const ready = new Color(1, 0.08, 0.04);
    for (const s of cameras) for (const x of track.lanes(s)) lights.push({ s: s - 0.52, x: x + 0.19, y: CAMERA.housing + 0.1, scale: 0.16, color: ready });
    const notices = cameras.map((s) => {
      const at = inTunnel(s - 300, 60) ? TUNNEL.from - 110 : s - 300;
      return { s: at, x: track.edge(at, 1) + 2.2 };
    });
    const picture = cameraPlate();
    const plate = surfaces.standard({ map: picture, emissiveMap: picture, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.5 }, 'none', undefined, 'rigid');
    props('camera-notices', 900, new PlaneGeometry(1.7, 1.7).translate(0, 3.1, 0.08), plate, notices);
    props('camera-notice-posts', 900, merge([box(0.1, 4.4, 0.1, 0, 1.8, 0, STEEL), box(1.74, 1.74, 0.04, 0, 3.1, 0.03, DARK)]), solid, notices);
  }

  // The tunnel: a hill over the road, a concrete face at each end, and two tubes.
  const tunnelLength = TUNNEL.to - TUNNEL.from;
  props('tunnel-hill', VIEW.ahead, tunnelLid(track, c), ground.verge, [{ s: TUNNEL.from, x: 0 }], LAYER.GROUND, tunnelLength);
  const tube = surfaces.standard({ roughness: 0.55, side: DoubleSide }, 'none', propExtension(c, uniforms, 'tube', TUBE_SURFACE, TUBE_GLOW), 'road');
  for (const { left, right } of tubes(track, c)) {
    props('tunnel-tube', VIEW.ahead, tunnelTube(left, right), tube, [{ s: TUNNEL.from, x: 0 }], LAYER.DETAIL, tunnelLength);
  }
  const face = merge(portalBoxes(track, c).map(([w, h, d, x, y, z], i) => box(w, h, d, x, y, z, i === 4 ? SNOW : CONCRETE)));
  props('tunnel-portals', VIEW.ahead, face, solid, [{ s: TUNNEL.from, x: 0 }, { s: TUNNEL.to, x: 0, yaw: 0 }], LAYER.DETAIL);

  const shoulder = shoulderProps(track);
  const bright = surfaces.standard({ roughness: 0.7, vertexColors: true }, 'none', { ...propExtension(c, uniforms, 'cone', '', CONE_GLOW), ownLights: true }, 'rigid');
  const cones = new LooseCones(track, props('cones', 600, coneGeometry(), bright, shoulder.cones));
  props('arrow-boards', 900, arrowBoard(), solid, shoulder.boards);
  props('warning-plates', 900, warningPlate(), bright, shoulder.plates);
  props('hazard-lamps', VIEW.ahead, new PlaneGeometry(1.1, 1.1), glowing(true, true), shoulder.lamps, LAYER.DETAIL);

  props('lights', VIEW.ahead, new PlaneGeometry(1.1, 1.1), glow, lights, LAYER.DETAIL);
  return { parts: out, cones, parked, flash: glowing(true), bridges: bridges.map((b) => b.s), oncoming: new Oncoming(scene, c, rng.fork('oncoming'), shapes, solid, glow) };
}
