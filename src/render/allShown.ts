import { InstancedBufferGeometry, InstancedMesh, Mesh, type Object3D } from 'three';

/**
 * Calls `draw` with everything under `root` shown, whether or not it is in view, so that one drawing sends all of it to
 * the graphics card: shapes and pictures go there when they are first drawn. What has `userData.cold` set is left as it
 * is, with everything on it. Lights are left alone too: another number of them would rebuild every shader.
 */
export function withAllShown(root: Object3D, draw: () => void): void {
  const undo: (() => void)[] = [];
  const show = (object: Object3D) => {
    if (object.userData['cold']) return;
    if (!('isLight' in object)) {
      const { visible, frustumCulled } = object;
      object.visible = true;
      object.frustumCulled = false;
      undo.push(() => Object.assign(object, { visible, frustumCulled }));
    }
    if (object instanceof Mesh) {
      // Out of view or not: see core/inView.ts and world/snow/ringView.ts.
      object.userData['whole'] = true;
      undo.push(() => (object.userData['whole'] = false));
    }
    if (object instanceof InstancedMesh && object.count === 0) {
      object.count = 1;
      undo.push(() => (object.count = 0));
    }
    const geometry = (object as Mesh).geometry;
    if (geometry instanceof InstancedBufferGeometry && geometry.instanceCount === 0) {
      geometry.instanceCount = 1;
      undo.push(() => (geometry.instanceCount = 0));
    }
    object.children.forEach(show);
  };
  show(root);
  try {
    draw();
  } finally {
    for (const step of undo) step();
  }
}
