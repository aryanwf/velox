import { BoxGeometry, Group, InstancedBufferGeometry, InstancedMesh, Mesh, MeshBasicMaterial, PointLight, Scene } from 'three';
import { expect, it } from 'vitest';
import { withAllShown } from '../../src/render/allShown';

const box = () => new Mesh(new BoxGeometry(), new MeshBasicMaterial());

it('shows everything while drawing and puts it back', () => {
  const scene = new Scene();
  const hidden = new Group();
  const mesh = box();
  mesh.visible = hidden.visible = false;
  hidden.add(mesh);
  const empty = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 4);
  empty.count = 0;
  const effect = new Mesh(new InstancedBufferGeometry(), new MeshBasicMaterial());
  (effect.geometry as InstancedBufferGeometry).instanceCount = 0;
  scene.add(hidden, empty, effect);
  const state = () => [hidden.visible, mesh.visible, mesh.frustumCulled, empty.count, (effect.geometry as InstancedBufferGeometry).instanceCount];
  const before = state();
  let during: unknown;
  withAllShown(scene, () => (during = state()));
  expect(during).toEqual([true, true, false, 1, 1]);
  expect(state()).toEqual(before);
});

it('leaves out what is cold, with all that hangs on it, and the lights', () => {
  const scene = new Scene();
  const cold = new Group();
  cold.userData['cold'] = true;
  const mesh = box();
  cold.visible = mesh.visible = false;
  cold.add(mesh);
  const light = new PointLight();
  light.visible = false;
  scene.add(cold, light);
  let during: unknown;
  withAllShown(scene, () => (during = [cold.visible, mesh.visible, light.visible]));
  expect(during).toEqual([false, false, false]);
});

it('puts everything back when the drawing fails', () => {
  const mesh = box();
  mesh.visible = false;
  expect(() => withAllShown(mesh, () => { throw new Error('lost'); })).toThrow('lost');
  expect(mesh.visible).toBe(false);
});
