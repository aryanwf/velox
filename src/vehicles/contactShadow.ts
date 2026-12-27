import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { LAYER } from '../core/stages';
import type { GameContext, VehicleSpec } from '../core/types';

const MARGIN = 0.45;

/** Soft shade under the body and a dark patch under each tyre. Without it a car on wheels seems to float. */
export function createContactShadow(ctx: GameContext, spec: VehicleSpec): Mesh {
  const width = spec.width + 2 * MARGIN;
  const length = spec.length + 2 * MARGIN;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  const scaleX = canvas.width / width;
  const scaleZ = canvas.height / length;
  g.setTransform(scaleX, 0, 0, scaleZ, canvas.width / 2, canvas.height / 2);
  const patch = (x: number, z: number, w: number, l: number, blur: number, alpha: number) => {
    g.save();
    g.filter = `blur(${blur * scaleX}px)`;
    g.fillStyle = `rgba(0, 0, 0, ${alpha})`;
    g.fillRect(x - w / 2, z - l / 2, w, l);
    g.restore();
  };
  patch(0, 0, spec.width * 0.86, spec.length * 0.9, 0.16, 0.86);
  for (const { position, width: tyre, radius } of spec.wheels) patch(position[0], position[2], tyre * 1.05, radius * 0.9, 0.05, 0.95);

  const material = ctx.surfaces.bend(
    new MeshBasicMaterial({ color: 0x000000, map: new CanvasTexture(canvas), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    'fixed',
  );
  const mesh = new Mesh(new PlaneGeometry(width, length).rotateX(-Math.PI / 2), material);
  mesh.layers.set(LAYER.DETAIL_NO_REFLECT);
  mesh.name = 'contact-shadow';
  return mesh;
}
