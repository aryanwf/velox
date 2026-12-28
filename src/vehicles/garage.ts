import { BoxGeometry, CylinderGeometry, Group, Mesh, PlaneGeometry, type Matrix4, TorusGeometry, type BufferGeometry, type IUniform, type Object3D, type PerspectiveCamera, Vector3 } from 'three';
import type { Vec3 } from '../core/types';
import type { Hero } from './hero';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYER } from '../core/stages';
import type { GameContext, GarageShowroom, SurfaceExtension } from '../core/types';
import { ROOM_LIGHT } from './heroMaterial';

/** Far enough to the side that no street lamp reaches it. Render space, so it follows the origin by itself. */
const ROOM_X = 400;

const box = (w: number, h: number, l: number, x: number, y: number, z: number) => new BoxGeometry(w, h, l).translate(x, y, z);
const merge = (parts: BufferGeometry[]) => mergeGeometries(parts) as BufferGeometry;

/** Underglow on whatever lies flat under the car. */
const POOL = /* glsl */ `
if (vNsrStraight.y < 0.1) {
  vec2 beyond = max(abs(vNsrStraight.xz - uRoom.xz) - (uGlowBox - vec2(0.3, 0.45)), 0.0);
  outgoingLight += uGlow * (0.55 * exp(-dot(beyond, beyond) * 6.0));
}
`;

/** The street's lights do not reach the room, so its own are computed. `uRoom` is the turntable centre. */
const lit = (key: string, room: IUniform<Vector3>, pool: Hero['pool'], paint = '', gloss = ''): SurfaceExtension => ({
  key,
  patch(shader) {
    shader.uniforms['uRoom'] = room;
    Object.assign(shader.uniforms, pool);
    shader.fragmentShader =
      `uniform vec3 uRoom;\nuniform vec3 uGlow;\nuniform vec2 uGlowBox;\n${ROOM_LIGHT}\n` +
      shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>\n${paint}`)
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight += diffuseColor.rgb * roomLight(vNsrStraight - uRoom, inverseTransformDirection(normal, viewMatrix));\n${gloss}\n${POOL}\n#include <opaque_fragment>`,
        );
  },
});

/** Sealed concrete: the planar mirror, blurred, over large slabs with stains and joints. */
const FLOOR_PAINT = /* glsl */ `
vec2 floorAt = vNsrStraight.xz - uRoom.xz;
float stain = nsrNoise(floorAt * 1.3 + 50.0) * 0.6 + nsrNoise(floorAt * 5.0 + 90.0) * 0.4;
vec2 slab = abs(fract(floorAt / 3.0) - 0.5);
float joint = smoothstep(0.4965, 0.4985, max(slab.x, slab.y));
float ring = smoothstep(0.03, 0.015, abs(length(floorAt) - 3.05));
diffuseColor.rgb *= mix(0.65, 1.1, stain) * (1.0 - 0.7 * joint);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.37, 0.03), ring * step(0.25, stain));
// Contact shadow, deepest under the sills.
vec2 under = max(abs(floorAt) - vec2(0.7, 1.9), 0.0);
diffuseColor.rgb *= 1.0 - 0.75 * exp(-dot(under, under) * 9.0);
`;
const FLOOR_MIRROR = /* glsl */ `{
  vec4 seen = uReflectionMatrix * vec4(vNsrWorld, 1.0);
  vec2 at = seen.xy / seen.w;
  float spread = 0.0025 + 0.006 * stain;
  vec3 mirrored = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float a = float(i) * 2.4;
    mirrored += texture2D(uReflectionMap, at + spread * sqrt(float(i) / 9.0) * vec2(cos(a), sin(a))).rgb;
  }
  float facing = clamp(normalize(cameraPosition - vNsrWorld).y, 0.0, 1.0);
  outgoingLight += mirrored / 9.0 * mix(0.5, 0.10, sqrt(facing)) * (1.0 - 0.6 * joint);
}`;

export interface Garage extends GarageShowroom {
  /** Moves the car into the room; called after the hero's own update. */
  pose(hero: Object3D): void;
}

/** A workshop bay with softboxes, beside the street. It uses the normal render pipeline, mirror included. */
export function createGarage(
  ctx: GameContext,
  studio: IUniform<number>,
  carInverse: IUniform<Matrix4>,
  pool: Hero['pool'],
  /** The driver's eyes in the car on the turntable, and how far its body is lowered. */
  driver: () => { readonly eye: Vec3; readonly drop: number },
): Garage {
  const { surfaces, scene } = ctx;
  const room = new Group();
  room.name = 'garage';
  room.visible = false;
  // Sent to the graphics card when somebody walks in.
  room.userData['cold'] = true;
  const add = (geometry: BufferGeometry, material: ReturnType<typeof surfaces.standard>, layer: number = LAYER.SHARED) => {
    const mesh = new Mesh(geometry, material);
    mesh.layers.set(layer);
    room.add(mesh);
    return mesh;
  };

  const centre: IUniform<Vector3> = { value: new Vector3(ROOM_X, 0, 0) };
  const plain = lit('garage', centre, pool);
  const wall = surfaces.standard({ color: 0x596065, roughness: 0.85 }, 'none', plain, 'fixed');
  const steel = surfaces.standard({ color: 0x33383c, roughness: 0.55 }, 'none', plain, 'fixed');
  const paint = surfaces.standard({ color: 0xb98512, roughness: 0.6 }, 'none', plain, 'fixed');
  const soft = surfaces.standard({ color: 0x111111, emissive: 0xfff1dc, emissiveIntensity: 2.6 }, 'none', undefined, 'fixed');
  const cold = surfaces.standard({ color: 0x111111, emissive: 0x8fdcff, emissiveIntensity: 2 }, 'none', undefined, 'fixed');
  const floor = surfaces.standard({ color: 0x4a4d4f, roughness: 0.6 }, 'none', lit('garage-floor', centre, pool, FLOOR_PAINT, FLOOR_MIRROR), 'fixed');

  add(new PlaneGeometry(26, 26).rotateX(-Math.PI / 2), floor, LAYER.GROUND);
  // Panelled walls with ribs, and a ceiling with beams.
  const walls: BufferGeometry[] = [box(26, 0.3, 26, 0, 6.2, 0)];
  const ribs: BufferGeometry[] = [];
  for (const turn of [0, 1, 2, 3]) {
    const spin = (g: BufferGeometry) => g.rotateY((turn * Math.PI) / 2);
    walls.push(spin(box(26, 6.2, 0.3, 0, 3.1, -13)));
    for (let k = -4; k <= 4; k++) ribs.push(spin(box(0.22, 6.2, 0.35, k * 3, 3.1, -12.75)));
    ribs.push(spin(box(26, 0.18, 0.4, 0, 1.15, -12.75)), spin(box(26, 0.3, 0.4, 0, 4.7, -12.75)));
  }
  for (let k = -4; k <= 4; k++) ribs.push(box(26, 0.4, 0.2, 0, 5.85, k * 3));
  add(merge(walls), wall);
  add(merge(ribs), steel);
  // Lifting frame around the car, tool cabinets and pipes.
  const frame: BufferGeometry[] = [];
  const posts = [-5, 5].flatMap((x) => [-4.5, 4.5].map((z) => ({ x, z, mesh: add(merge([box(0.3, 4.4, 0.3, x, 2.2, z), box(0.7, 0.06, 0.7, x, 0.03, z)]), steel) })));
  for (const x of [-5, 5]) frame.push(box(0.3, 0.3, 9.3, x, 4.4, 0));
  for (const z of [-4.5, 4.5]) frame.push(box(10.3, 0.3, 0.3, 0, 4.4, z));
  for (let k = 0; k < 4; k++) frame.push(new CylinderGeometry(0.07, 0.07, 25, 10).rotateX(Math.PI / 2).translate(-12.3 + k * 0.02, 5 + k * 0.2, 0));
  add(merge(frame), steel);
  const cabinets: BufferGeometry[] = [];
  const drawers: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (let k = -2; k <= 2; k++) {
      cabinets.push(box(0.7, 1.1, 1.5, side * 11.9, 0.6, k * 1.6));
      for (let d = 0; d < 5; d++) drawers.push(box(0.03, 0.02, 1.2, side * 11.53, 0.25 + d * 0.2, k * 1.6));
    }
  }
  add(merge(cabinets), paint);
  add(merge(drawers), steel);
  // The lights you see are the lights the paint reflects: see studioReflection() in heroMaterial.ts.
  add(merge([box(1.1, 0.06, 7, -2.6, 4.1, 0), box(1.1, 0.06, 7, 2.6, 4.1, 0), box(4, 0.06, 0.5, 0, 4.1, -4.5), box(4, 0.06, 0.5, 0, 4.1, 4.5)]), soft);
  // Beside the car, at the height of the camera.
  const panels = [-6.4, 6.4].map((x) => ({ x, mesh: add(box(0.06, 0.84, 10, x, 2.3, 0), soft) }));
  add(merge([box(0.06, 0.06, 24, -12.5, 1.32, 0), box(0.06, 0.06, 24, 12.5, 1.32, 0), box(24, 0.06, 0.06, 0, 1.32, -12.5), box(24, 0.06, 0.06, 0, 1.32, 12.5)]), cold);
  // Turntable.
  add(new CylinderGeometry(2.85, 2.95, 0.02, 72).translate(0, 0.012, 0), steel, LAYER.DETAIL_NO_REFLECT);
  add(new TorusGeometry(2.86, 0.014, 8, 96).rotateX(Math.PI / 2).translate(0, 0.022, 0), cold, LAYER.DETAIL_NO_REFLECT);
  scene.add(room);

  let active = false;
  let yaw = 2.5;
  let pitch = 0.2;
  let distance = 6.6;
  let seated = false;
  /** What was on screen before, with its layers: rain and splashes switch their own `visible` back on every frame. */
  const hidden = new Map<Object3D, number>();

  return {
    get active() {
      return active;
    },
    enter() {
      if (active) return;
      active = true;
      room.visible = true;
      room.userData['cold'] = false;
      studio.value = 1;
      ctx.uniforms.uIndoors.value = 1;
    },
    exit() {
      if (!active) return;
      active = false;
      room.visible = false;
      studio.value = 0;
      ctx.uniforms.uIndoors.value = 0;
      for (const [object, mask] of hidden) {
        object.visible = true;
        object.layers.mask = mask;
      }
      hidden.clear();
    },
    sit(nextYaw, nextPitch) {
      seated = true;
      yaw = nextYaw;
      pitch = nextPitch;
    },
    orbit(nextYaw, nextPitch, nextDistance) {
      seated = false;
      yaw = nextYaw;
      pitch = Math.min(1.2, Math.max(0.02, nextPitch));
      distance = Math.min(11, Math.max(3.2, nextDistance));
    },
    pose(hero) {
      if (!active) return;
      // The street is hidden, not unloaded. Chunks may come and go, so this looks again every frame.
      for (const object of scene.children) {
        if (object === room || object === hero || 'isLight' in object || hidden.has(object) || !object.visible) continue;
        hidden.set(object, object.layers.mask);
        object.visible = false;
        object.layers.mask = 0;
      }
      const z = ctx.space.pivotZ;
      room.position.set(ROOM_X, 0, z);
      centre.value.z = z;
      hero.position.set(ROOM_X, 0.022 - driver().drop, z);
      hero.rotation.set(0, 0, 0);
      hero.updateWorldMatrix(false, false);
      carInverse.value.copy(hero.matrixWorld).invert();
    },
    aim(camera: PerspectiveCamera) {
      if (!active) return;
      if (seated) {
        const { eye: [x, y, z], drop } = driver();
        camera.position.set(ROOM_X + x, 0.022 - drop + y + 0.02, ctx.space.pivotZ + z + 0.06);
        camera.rotation.set(-pitch, yaw, 0, 'YXZ');
        camera.fov = camera.aspect < 1 ? 84 : 66;
        camera.near = 0.06;
        for (const { mesh } of [...posts, ...panels]) mesh.visible = true;
        camera.updateProjectionMatrix();
        return;
      }
      camera.near = 0.3;
      const flat = Math.cos(pitch) * distance;
      const z = ctx.space.pivotZ;
      camera.position.set(ROOM_X + Math.sin(yaw) * flat, 0.7 + Math.sin(pitch) * distance, z + Math.cos(yaw) * flat);
      // From further away the camera would look at the back of a panel instead of the car.
      const side = Math.sin(yaw) * flat;
      for (const { x, mesh } of panels) mesh.visible = x < 0 ? side > x + 0.2 : side < x - 0.2;
      // A post on the side of the camera would stand in front of the car.
      for (const { x, z: along, mesh } of posts) mesh.visible = (x * Math.sin(yaw) + along * Math.cos(yaw)) / Math.hypot(x, along) < 0.3;
      camera.lookAt(ROOM_X, 0.68, z);
      camera.fov = camera.aspect < 1 ? 58 : 34;
      camera.updateProjectionMatrix();
    },
  };
}
