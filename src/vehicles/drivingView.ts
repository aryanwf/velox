/**
 * What the player's car draws while driving: from behind, the light lists of lightShapes.ts, and nothing at all of a shape
 * that lies outside the view. Chosen for the camera of each picture just before the draw and put back right after it, so
 * nothing is made or sent to the graphics card, and the mirror and the shadows see the car as they always did.
 */
import { Box3, Frustum, Matrix4, Mesh, Vector3, type Camera, type Object3D } from 'three';
import type { VehicleSpec } from '../core/types';

/** From closer to the car than this, metres, it is drawn in full. */
const CLOSE = 2;

export interface DrivingView {
  /** On the road under way. The garage, menus, photo mode, replay and results show the full car. */
  driving: boolean;
  /** Dented, or with a part loose: the shader moves it, so its bounds no longer hold it. */
  hit: boolean;
  /** World to car, as of this frame. */
  readonly carInverse: Matrix4;
}

const eye = new Vector3();
const box = new Box3();
const frustum = new Frustum();
const projection = new Matrix4();

/** How far the camera is from the box around the car, metres. */
function distance(camera: Camera, { width, height, length }: VehicleSpec, carInverse: Matrix4): number {
  eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(carInverse);
  return Math.hypot(Math.max(Math.abs(eye.x) - width / 2, 0), Math.max(eye.y - height, -eye.y, 0), Math.max(Math.abs(eye.z) - length / 2, 0));
}

/**
 * Whether nothing of a shape can be on screen: the box around all its points lies wholly beyond one side of the view.
 * three.js tests only a sphere, which for the body of a car reaches far past its nose.
 */
function outside(mesh: Mesh, camera: Camera): boolean {
  frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return !frustum.intersectsBox(box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
}

/** Makes the meshes of a car in full detail follow `view`. */
export function drawByView(car: Object3D, layer: number, spec: VehicleSpec, view: Readonly<DrivingView>): void {
  car.traverse((node) => {
    if (!(node instanceof Mesh) || node.layers.mask !== 1 << layer) return;
    let start = 0;
    let count = 0;
    node.onBeforeRender = (_renderer, _scene, camera, geometry) => {
      ({ start, count } = geometry.drawRange);
      // Made with the first picture, which is drawn while loading.
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (!view.driving) return;
      const light = geometry.userData['light'] as readonly number[] | undefined;
      if (!view.hit && outside(node, camera)) geometry.setDrawRange(start, 0);
      else if (light && distance(camera, spec, view.carInverse) > CLOSE) geometry.setDrawRange(light[view.hit ? 2 : 0]!, light[view.hit ? 3 : 1]!);
    };
    node.onAfterRender = (_renderer, _scene, _camera, geometry) => geometry.setDrawRange(start, count);
  });
}
