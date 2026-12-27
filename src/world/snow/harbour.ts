import { AdditiveBlending, BufferAttribute, Color, ConeGeometry, DoubleSide, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYER } from '../../core/stages';
import type { GameContext } from '../../core/types';
import type { Prop } from './roadside';

/** Height of the lamp above the ice. */
const SCALE = 1.45;
const LAMP = 20.1 * SCALE;
const PLAIN = new Color(1, 1, 1);

/** The landmark of the stage stands on a skerry in the lake, left of the driven line. Null on a route without a lake. */
export function lighthouseAt({ track }: Pick<GameContext, 'track'>): { readonly s: number; readonly x: number } | null {
  let from = -1;
  let to = -1;
  for (let s = 0; s < track.length; s += 2) {
    if (track.segment(s).surface !== 'ice') continue;
    if (from < 0) from = s;
    to = s;
  }
  return from < 0 ? null : { s: from + (to - from) * 0.5, x: -(track.halfWidth((from + to) / 2) + 37) };
}

/** The lighthouse, and a jetty with two boats that the ice has caught. */
export function planHarbour(ctx: GameContext): Prop[] {
  const at = lighthouseAt(ctx);
  if (!at) return [];
  const { s, x } = at;
  const put = (node: string, ds: number, dx: number, yaw: number, y = 0, scale = 1): Prop => ({ node, s: s + ds, x: x + dx, y, yaw, scale, tint: PLAIN });
  return [
    put('lighthouse', 0, 0, 0.5, 0, SCALE),
    put('jetty', -17, 10, 1.1),
    put('boat_a', -24, 12, 0.7, 0.05),
    put('boat_b', -15.5, 17.5, 2.5, 0.05),
  ].sort((a, b) => a.s - b.s);
}

/** At night: the lamp glows, and two beams sweep over the ice. */
export function createBeacon(ctx: GameContext, night: number): (playerS: number, time: number) => void {
  const at = lighthouseAt(ctx);
  if (!at || night === 0) return () => {};
  const { s, x } = at;
  const long = 110;
  const beam = (turn: number) => {
    const cone = new ConeGeometry(5.5, long, 14, 1, true).rotateZ(Math.PI / 2).translate(-long / 2, 0, 0).rotateY(turn);
    const p = cone.getAttribute('position');
    const shade = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) shade.fill(Math.hypot(p.getX(i), p.getZ(i)) < 1 ? 1 : 0, i * 3, i * 3 + 3);
    cone.setAttribute('color', new BufferAttribute(shade, 3));
    return cone;
  };
  const material = new MeshBasicMaterial({ color: new Color(0.5, 0.44, 0.32), vertexColors: true, transparent: true, opacity: 0.3, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
  const mesh = new Mesh(mergeGeometries([beam(0), beam(Math.PI)]), ctx.surfaces.bend(material, 'rigid'));
  mesh.name = 'lighthouse-beam';
  mesh.frustumCulled = false;
  mesh.layers.set(LAYER.DETAIL_NO_REFLECT);
  ctx.scene.add(mesh);
  const lamp = ctx.lights.add({ kind: 'sign', position: new Vector3(x, LAMP, 0), color: new Color(1, 0.86, 0.6), intensity: 240, range: 40, volumetric: 0.8, priority: 1, enabled: true });
  return (playerS, time) => {
    const near = Math.abs(s - playerS) < 800;
    mesh.visible = lamp.enabled = near;
    lamp.position.z = ctx.space.toZ(s);
    mesh.position.set(x, LAMP, lamp.position.z);
    mesh.rotation.y = time * 0.55;
  };
}
