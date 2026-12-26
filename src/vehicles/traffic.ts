import { BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYER } from '../core/stages';
import { lerpState, type FrameInfo, type GameContext, type VehicleSpec } from '../core/types';
import { TRAFFIC_SPECS } from '../core/vehicleSpecs';

const PAINT = [0x8d9399, 0x23272c, 0x7c1f1c, 0x2d4a63, 0xb7b2a6, 0xb87420];
const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);

const box = (w: number, h: number, l: number, x: number, y: number, z: number) => new BoxGeometry(w, h, l).translate(x, y, z);
const merge = (parts: BufferGeometry[]) => mergeGeometries(parts) as BufferGeometry;

/** Tail lights per type, in vehicle space. */
function tailLights({ name, length: l, width: w, height: h }: VehicleSpec): BufferGeometry {
  const z = l / 2 + 0.02;
  if (h < 2.2) return box(w * 0.9, 0.07, 0.04, 0, 0.8, z);
  const side = w * 0.44;
  const top = box(w * 0.88, 0.07, 0.04, 0, h - 0.15, z);
  const tall = name === 'truck' ? h - 0.8 : h * 0.35;
  return merge([top, ...[-side, side].map((x) => box(0.09, tall, 0.04, x, name === 'truck' ? h / 2 + 0.3 : h * 0.45, z))]);
}

function shapes(spec: VehicleSpec) {
  const { length: l, width: w, height: h, hoverHeight, pods } = spec;
  const boxy = h > 2.2;
  const deck = boxy ? h : h * 0.65;
  const body = [box(w, deck - hoverHeight, l, 0, (deck + hoverHeight) / 2, 0)];
  if (!boxy) body.push(box(w * 0.75, h - deck, l * 0.45, 0, (h + deck) / 2, 0));
  return {
    body: merge(body),
    dark: merge(pods.map(([x, y, z]) => new CylinderGeometry(0.3, 0.3, 0.16, 16).translate(x, y - 0.1, z))),
    tail: tailLights(spec),
    pods: merge(pods.map(([x, y, z]) => new CylinderGeometry(0.31, 0.31, 0.03, 16).translate(x, y - 0.17, z))),
  };
}

/** One set of instanced meshes per vehicle type: draw calls do not grow with traffic. */
export function createTraffic(ctx: GameContext, max: number): (frame: FrameInfo) => void {
  const { surfaces, stageMaterials, scene } = ctx;
  const materials: Record<keyof ReturnType<typeof shapes>, { flat: Material; pbr: Material }> = {
    body: { flat: surfaces.flat(0xffffff), pbr: surfaces.standard({ color: 0xffffff, roughness: 0.4, metalness: 0.2 }) },
    dark: { flat: surfaces.flat(0x30353d), pbr: surfaces.standard({ color: 0x0a0b0d, roughness: 0.4 }) },
    tail: { flat: surfaces.flat(0xa01414), pbr: surfaces.standard({ color: 0x300404, emissive: 0xff2410, emissiveIntensity: 7 }, 'none') },
    pods: { flat: surfaces.flat(0x7fd8dc), pbr: surfaces.standard({ color: 0x06282c, emissive: 0x6fe4ff, emissiveIntensity: 1.5 }, 'none') },
  };

  const types = TRAFFIC_SPECS.map((spec) => {
    const geometry = shapes(spec);
    const make = (part: keyof typeof geometry) => {
      const mesh = new InstancedMesh(geometry[part], materials[part].pbr, max);
      mesh.name = `traffic-${spec.name}-${part}`;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.layers.set(LAYER.SHARED);
      stageMaterials.bind(mesh, materials[part]);
      scene.add(mesh);
      return mesh;
    };
    const body = make('body');
    // Allocated up front: a colour buffer appearing later would recompile the shared material.
    body.setColorAt(0, new Color());
    return { body, meshes: [body, make('dark'), make('tail'), make('pods')], count: 0 };
  });

  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const position = new Vector3();
  const color = new Color();

  return (frame) => {
    for (const type of types) type.count = 0;
    // Rivals borrow a traffic model until they have their own.
    for (const car of [...frame.sim.traffic, ...frame.sim.rivals]) {
      const type = types[car.type];
      if (!type) continue;
      const { s, x, yaw } = lerpState(car, frame.alpha);
      const bob = 0.03 * Math.sin(frame.time * 1.7 + car.id);
      matrix.compose(position.set(x, bob, ctx.space.toZ(s)), rotation.setFromAxisAngle(UP, yaw), ONE);
      for (const mesh of type.meshes) mesh.setMatrixAt(type.count, matrix);
      type.body.setColorAt(type.count++, color.set(PAINT[Math.floor(car.variant * PAINT.length)] ?? PAINT[0]!));
    }
    for (const type of types) {
      for (const mesh of type.meshes) {
        mesh.count = type.count;
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (type.body.instanceColor) type.body.instanceColor.needsUpdate = true;
    }
  };
}
