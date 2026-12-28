import { Object3D } from 'three';

const OF_THREE = Object3D.prototype.updateMatrixWorld;

/**
 * As updateMatrixWorld() of three.js, but leaves out what is hidden and all that hangs on it. Nothing is remembered from
 * one frame to the next: what is shown again gets its matrices in the same frame, before it is drawn. Those of hidden
 * objects are out of date.
 */
export function updateShownMatrices(object: Object3D, force = false): void {
  // Kinds that do more than that, as cameras do, keep their own way.
  if (object.updateMatrixWorld !== OF_THREE) return object.updateMatrixWorld(force);
  // Of this one object. Returns whether what hangs on it has to follow.
  const moved = object.updateWorldMatrix(false, false, force) as unknown as boolean;
  const { children } = object;
  for (let i = 0; i < children.length; i++) if (children[i]!.visible) updateShownMatrices(children[i]!, moved);
}
