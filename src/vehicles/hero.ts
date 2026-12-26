import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Group, Mesh, TorusGeometry, Vector3, type Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LightEmitter } from '../core/lights';
import { LAYER } from '../core/stages';
import type { AttachPoint, GameContext, PlayerState } from '../core/types';
import { defaultVehicleConfig, type VehicleConfig } from '../core/vehicleConfig';
import { HERO_ATTACH, HERO_SPEC } from '../core/vehicleSpecs';

const box = (w: number, h: number, l: number, x: number, y: number, z: number) => new BoxGeometry(w, h, l).translate(x, y, z);
const merge = (parts: BufferGeometry[]) => mergeGeometries(parts) as BufferGeometry;

/** Box whose top is narrower than its base: `inset` on the sides, `front` and `back` along z. */
function wedge(w: number, h: number, l: number, inset: number, front: number, back: number): BufferGeometry {
  const g = new BoxGeometry(w, h, l);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0) continue;
    p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * inset);
    p.setZ(i, p.getZ(i) + (p.getZ(i) < 0 ? front : -back));
  }
  g.computeVertexNormals();
  return g;
}

/** "07" from bars. */
function digits(): BufferGeometry {
  const bar = (x: number, y: number, w: number, h: number) => box(w, h, 0.01, x, y, 0);
  return merge([
    bar(-0.1, 0.12, 0.12, 0.03),
    bar(-0.1, -0.12, 0.12, 0.03),
    bar(-0.16, 0, 0.03, 0.24),
    bar(-0.04, 0, 0.03, 0.24),
    bar(0.1, 0.12, 0.14, 0.03),
    bar(0.15, 0, 0.03, 0.24),
  ]);
}

export interface Hero {
  readonly group: Group;
  readonly config: VehicleConfig;
  applyConfig(config: VehicleConfig): void;
  attachPoint(name: AttachPoint, out: Vector3): Vector3;
  update(player: PlayerState, x: number, z: number, yaw: number): void;
}

/** Placeholder with the three model states the reel has: FLAT (0), STAGE1 (1) and FULL (2-6). */
export function createHero(ctx: GameContext): Hero {
  const { surfaces, stageMaterials, lights } = ctx;
  const group = new Group();
  group.name = 'hero';

  const add = (geometry: BufferGeometry, material: Material, layer: number, flat?: Material) => {
    const mesh = new Mesh(geometry, material);
    mesh.layers.set(layer);
    if (flat) stageMaterials.bind(mesh, { flat, pbr: material });
    group.add(mesh);
    return mesh;
  };

  const yellow = surfaces.standard({ color: 0xd9a017, roughness: 0.5, metalness: 0.1 });
  const black = surfaces.standard({ color: 0x0b0d0f, roughness: 0.4 });
  const bare = surfaces.standard({ color: 0x8f9290, roughness: 0.6 });
  const red = surfaces.standard({ color: 0x300404, emissive: 0xff2a10, emissiveIntensity: 5 }, 'none');
  const cyan = surfaces.standard({ color: 0x06282c, emissive: 0x6fe4ff, emissiveIntensity: 5 }, 'none');

  add(wedge(1.96, 0.5, 4.5, 0.2, 1.3, 0.2).translate(0, 0.75, 0), yellow, LAYER.SHARED, surfaces.flat(0xfcde36));
  add(wedge(1.1, 0.5, 2.1, 0.24, 0.7, 0.6).translate(0, 1.25, 0.1), black, LAYER.SHARED, surfaces.flat(0x8cc9dc));
  add(box(1.75, 0.07, 0.05, 0, 0.82, 2.27), red, LAYER.SHARED, surfaces.flat(0x8f1212));

  const disc = (radius: number, depth: number) => new CylinderGeometry(radius, radius, depth, 24);
  const flatDiscs = merge(HERO_SPEC.thrusters.map(([x, y, z]) => disc(0.2, 0.1).rotateX(Math.PI / 2).translate(x, y, z)));
  add(flatDiscs, surfaces.flat(0x9ff0ee), LAYER.FLAT);
  add(flatDiscs, surfaces.standard({ color: 0x59b8c4 }, 'none'), LAYER.STAGE1);
  add(merge([box(2.2, 0.06, 0.4, 0, 1.25, 2.05), box(0.06, 0.3, 0.2, -0.7, 1.1, 2.05), box(0.06, 0.3, 0.2, 0.7, 1.1, 2.05)]), yellow, LAYER.STAGE1);

  add(merge(HERO_SPEC.pods.map(([x, y, z]) => disc(0.26, 0.14).translate(x, y, z))), black, LAYER.SHARED, surfaces.flat(0xc9ced6));
  add(
    merge([
      ...HERO_SPEC.thrusters.map(([x, y, z]) => new TorusGeometry(0.17, 0.018, 8, 24, 2.45).rotateZ(-2.8).translate(x, y, z + 0.03)),
      ...HERO_SPEC.pods.map(([x, y, z]) => new TorusGeometry(0.23, 0.015, 8, 28).rotateX(Math.PI / 2).translate(x, y - 0.07, z)),
    ]),
    cyan,
    LAYER.FULL,
  );
  add(box(0.5, 0.26, 0.9, -0.68, 0.95, 1.68), bare, LAYER.FULL);
  add(box(0.5, 0.26, 0.9, 0.68, 0.95, 1.68), yellow, LAYER.FULL);
  add(merge([box(1.8, 0.2, 0.06, 0, 0.72, 2.24), box(1.1, 0.04, 0.24, 0, 1.12, 2.1), box(0.16, 0.08, 1.9, 0, 1.42, 0.7)]), black, LAYER.FULL);
  add(digits().rotateX(-0.15).translate(0.68, 0.98, 2.14), black, LAYER.FULL);
  const ticks = Array.from({ length: 18 }, (_, i) => 0.14 + i * 0.03).flatMap((x) => [-x, x]);
  add(merge(ticks.map((x) => box(0.012, 0.09, 0.02, x, 0.71, 2.28))), red, LAYER.FULL);

  const emitter = (color: number, intensity: number, range: number): LightEmitter =>
    lights.add({ position: new Vector3(), color: new Color(color), intensity, range, volumetric: 0, priority: 50, enabled: true });
  const thruster = emitter(0x6fe4ff, 1.2, 6);
  const tail = emitter(0xff2a14, 1, 8);
  /** Keeps the paint readable in the dark. */
  const fill = emitter(0xffe2b8, 7, 14);

  let config = defaultVehicleConfig();
  return {
    group,
    get config() {
      return config;
    },
    applyConfig(next) {
      config = structuredClone(next);
      yellow.color.set(next.paint.primary.color);
      bare.color.set(next.paint.secondary.color);
      black.color.set(next.paint.trim.color);
      red.emissive.set(next.lights);
      tail.color.set(next.lights);
      cyan.emissive.set(next.glow);
      thruster.color.set(next.glow);
    },
    attachPoint(name, out) {
      return out.fromArray(HERO_ATTACH[name]).applyEuler(group.rotation).add(group.position);
    },
    update(player, x, z, yaw) {
      group.position.set(x, player.bob, z);
      const pitch = player.pitch ?? 0.012 * player.throttle - 0.03 * player.brake;
      group.rotation.set(pitch, yaw, -player.roll, 'YXZ');
      red.emissiveIntensity = 5 + 6 * player.brake;
      cyan.emissiveIntensity = 5 + 5 * player.boost;
      tail.intensity = 1 + 4 * player.brake;
      thruster.intensity = 1.2 + 4 * player.boost;
      thruster.position.set(x, 0.3, z + 2.7);
      tail.position.set(x, 0.8, z + 3);
      fill.position.set(x, 4.2, z + 4.2);
    },
  };
}
