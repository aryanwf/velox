import { BoxGeometry, BufferGeometry, CylinderGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry, Matrix4, TorusGeometry } from 'three';
import { CHUNK_LENGTH } from '../core/config';
import type { Track } from '../core/track';
import type { SurfaceExtension } from '../core/types';
import { around } from './glsl';

/**
 * The landmark of the Boulevard: copper rings over the road, with lit globes on their orbits. The outer pair of rings
 * stands in the square like a gate; everything inside it hangs well above the road and the camera.
 */
export const ORRERY = {
  /** Chunk of the Boulevard it stands in, on the first straight. */
  chunk: 4,
  /** How far the buildings around the square step back. */
  setback: 22,
  radius: 25,
  /** Height of the middle of the outer rings, and of the orbits. */
  middle: 17,
  centre: 25.5,
} as const;

/** Orbits from the outside in: radius, tube, tilt about x and roll about z. */
const ORBITS = [
  { radius: 14, tube: 0.36, tilt: 1.22, roll: 0.3 },
  { radius: 10, tube: 0.3, tilt: 0.95, roll: -0.55 },
  { radius: 6, tube: 0.26, tilt: 0.45, roll: 0.35 },
] as const;

type Rgb = readonly [number, number, number];
interface Globe {
  readonly orbit: number;
  readonly size: number;
  /** Radians per second and at the start. */
  readonly speed: number;
  readonly phase: number;
  readonly color: Rgb;
  readonly glow: number;
}
/** The lamp in the middle and six globes. Steady light: only their places change. */
export const GLOBES: readonly Globe[] = [
  { orbit: -1, size: 2.3, speed: 0, phase: 0, color: [0.8, 0.9, 1], glow: 2.6 },
  { orbit: 0, size: 1.35, speed: 0.11, phase: 0.6, color: [1, 0.1, 0.05], glow: 2.6 },
  { orbit: 0, size: 0.8, speed: 0.11, phase: 3.9, color: [1, 0.89, 0.71], glow: 2.2 },
  { orbit: 1, size: 1.1, speed: -0.17, phase: 2.2, color: [1, 0.49, 0.03], glow: 2.4 },
  { orbit: 1, size: 0.65, speed: -0.17, phase: 5.4, color: [0.2, 0.82, 0.74], glow: 2.2 },
  { orbit: 2, size: 0.75, speed: 0.27, phase: 1, color: [0.13, 0.32, 1], glow: 4 },
  { orbit: 2, size: 0.5, speed: 0.27, phase: 4.3, color: [1, 0.89, 0.71], glow: 2.2 },
];
export const GLOBE_ATTRIBUTES = ['aOrbit', 'aTilt', 'aGlobe'] as const;

export const hasOrrery = (index: number, track?: Track): boolean => track?.id === 'boulevard' && index === ORRERY.chunk;
/** Chunks from which one sees it: nothing heavy may hang over the road there. */
export const facesOrrery = (index: number, track?: Track): boolean => track?.id === 'boulevard' && index >= 0 && index <= ORRERY.chunk + 1;

/** What the plan stores for each globe, in the order of GLOBE_ATTRIBUTES. */
export const globeData = ({ orbit, speed, phase, color, glow }: Globe): readonly number[] => {
  const path = ORBITS[orbit];
  return [path?.radius ?? 0, speed, phase, glow, path?.tilt ?? 0, path?.roll ?? 0, 0, 0, ...color, 0];
};

const COPPER: Rgb = [0.5, 0.2, 0.1];
const VERDIGRIS: Rgb = [0.16, 0.5, 0.43];
/** Hidden floodlights: strongest on what faces the traffic, fading upwards on the gates. Baked in, so it costs nothing and never flickers. */
const flood = (from: number, height: number) => (y: number, facing: number) => from * (0.35 + 0.65 * Math.max(0, facing)) * (height > 0 ? 0.3 + 0.7 * Math.exp(-y / height) : 1);
const GATE_LIGHT = flood(1.5, 16);
const ORBIT_LIGHT = flood(1.1, 0);
const PEARL: Rgb = [0.8, 0.9, 1];
const STONE: Rgb = [0.24, 0.235, 0.22];
/** Texture layers of the kit. */
const METAL = 4;
const STONES = 3;

/** Everything that stands still, standing on the ground at the middle of the road. `fine` is false on low quality. */
export function orreryGeometry(fine: boolean): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const kit: number[] = [];
  const add = (geometry: BufferGeometry, move: Matrix4, rgb: Rgb, layer: number, glow: number | ReturnType<typeof flood> = 0) => {
    const flat = (geometry.index ? geometry.toNonIndexed() : geometry).applyMatrix4(move);
    position.push(...flat.getAttribute('position').array);
    normal.push(...flat.getAttribute('normal').array);
    for (let i = 0; i < flat.getAttribute('position').count; i++) {
      color.push(...rgb);
      kit.push(layer, typeof glow === 'number' ? glow : glow(flat.getAttribute('position').getY(i), flat.getAttribute('normal').getZ(i)));
    }
  };
  const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z);
  const { radius, middle, centre } = ORRERY;
  const [sides, steps] = fine ? [8, 72] : [5, 36];

  // Two gates side by side. They go into the ground a little below the square.
  const below = Math.asin((middle + 0.4) / radius);
  const turn = new Matrix4().makeRotationZ(-below);
  for (const z of [-1.5, 1.5]) add(new TorusGeometry(radius, 0.42, sides, steps, Math.PI + 2 * below), at(0, middle, z).multiply(turn), COPPER, METAL, GATE_LIGHT);
  const rungs = fine ? 28 : 14;
  for (let i = 0; i <= rungs; i++) {
    const a = -below + 0.09 + ((Math.PI + 2 * below - 0.18) * i) / rungs;
    const [x, y] = [Math.cos(a) * radius, middle + Math.sin(a) * radius];
    add(new BoxGeometry(0.3, 0.3, 2.6), at(x, y, 0).multiply(new Matrix4().makeRotationZ(a)), VERDIGRIS, METAL, GATE_LIGHT);
    // Hour marks: lit studs on the side that faces the traffic.
    if (i % 2 === 0) add(new BoxGeometry(0.7, 0.4, 0.16), at(x, y, 1.98).multiply(new Matrix4().makeRotationZ(a)), PEARL, METAL, 3);
  }
  const foot = Math.cos(below) * radius;
  for (const s of [-1, 1]) {
    add(new BoxGeometry(3.4, 1.4, 6), at(s * foot, 0.7, 0), STONE, STONES);
    add(new BoxGeometry(2.4, 1, 4.8), at(s * foot, 1.9, 0), STONE, STONES);
  }
  // The axle and the orbits hanging from it.
  add(new CylinderGeometry(0.28, 0.28, middle + radius - centre, sides), at(0, (middle + radius + centre) / 2, 0), COPPER, METAL, ORBIT_LIGHT);
  for (const { radius: r, tube, tilt, roll } of ORBITS) {
    // A torus stands upright; laid flat it lies in the plane that the globes start from.
    const lie = new Matrix4().makeRotationFromEuler(new Euler(tilt, 0, roll, 'ZYX')).multiply(new Matrix4().makeRotationX(Math.PI / 2));
    add(new TorusGeometry(r, tube, sides, fine ? 56 : 28), at(0, centre, 0).multiply(lie), r > 12 || r < 8 ? COPPER : VERDIGRIS, METAL, ORBIT_LIGHT);
    // Spokes to the axle, so that nothing floats.
    for (const s of [-1, 1]) {
      const spoke = new CylinderGeometry(0.13, 0.13, r, 5).rotateZ(Math.PI / 2).translate((s * r) / 2, 0, 0);
      add(spoke, at(0, centre, 0).multiply(new Matrix4().makeRotationFromEuler(new Euler(tilt, 0, roll, 'ZYX'))), COPPER, METAL, ORBIT_LIGHT);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  geometry.setAttribute('kit', new Float32BufferAttribute(kit, 2));
  return geometry;
}

export const globeGeometry = (fine: boolean): BufferGeometry => new IcosahedronGeometry(1, fine ? 3 : 1);

/** Globes move along their orbit in the vertex shader, so nothing is uploaded and a still matches the drive. */
export const globeExtension: SurfaceExtension = {
  key: 'city-globes',
  patch(shader) {
    const vertex = around(
      shader.vertexShader,
      'begin_vertex',
      '',
      /* glsl */ `
      float globeAt = aOrbit.z + uTime * aOrbit.y;
      vec3 globeFrom = vec3(cos(globeAt), 0.0, sin(globeAt)) * aOrbit.x;
      globeFrom.yz = vec2(globeFrom.y * cos(aTilt.x) - globeFrom.z * sin(aTilt.x), globeFrom.y * sin(aTilt.x) + globeFrom.z * cos(aTilt.x));
      globeFrom.xy = vec2(globeFrom.x * cos(aTilt.y) - globeFrom.y * sin(aTilt.y), globeFrom.x * sin(aTilt.y) + globeFrom.y * cos(aTilt.y));
      transformed += globeFrom / length(instanceMatrix[0].xyz);
      vGlobe = vec4(aGlobe.rgb, aOrbit.w);
      `,
    );
    shader.vertexShader = `uniform float uTime;\nattribute vec4 aOrbit;\nattribute vec4 aTilt;\nattribute vec4 aGlobe;\nvarying vec4 vGlobe;\n${vertex}`;
    let fragment = around(shader.fragmentShader, 'map_fragment', 'diffuseColor.rgb = vGlobe.rgb * 0.5 + 0.02;');
    // A little darker at the rim, so that they read as round glass.
    fragment = around(fragment, 'emissivemap_fragment', 'totalEmissiveRadiance = vGlobe.rgb * vGlobe.a * (0.55 + 0.45 * clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0));');
    shader.fragmentShader = `varying vec4 vGlobe;\n${fragment}`;
  },
};

/** Where the middle of the Orrery is, from the start of its chunk. */
export const ORRERY_Z = -CHUNK_LENGTH / 2;
