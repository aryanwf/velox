import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { MakeStandIn } from '../../src/core/standIns';
import { StandIns } from '../../src/render/standIns';

const own = { geometry: new BoxGeometry(), material: new MeshBasicMaterial() };
const other = { geometry: new BoxGeometry(), material: new MeshBasicMaterial() };

function scene(make: MakeStandIn) {
  const root = new Group();
  const mesh = new Mesh(own.geometry, own.material);
  mesh.userData['standIn'] = make;
  root.add(mesh);
  return { root, mesh };
}

describe('stand-ins', () => {
  it('are not even asked for while the option is off', () => {
    const make = vi.fn<MakeStandIn>(() => other);
    const { root, mesh } = scene(make);
    const standIns = new StandIns(root);
    expect(standIns.apply()).toBe(false);
    standIns.restore();
    expect(make).not.toHaveBeenCalled();
    expect(standIns.unsent).toBe(false);
    expect(mesh.material).toBe(own.material);
  });

  it('are in place for one pass only, and made once however often the option is switched', () => {
    const make = vi.fn<MakeStandIn>(() => other);
    const { root, mesh } = scene(make);
    const standIns = new StandIns(root);
    for (let i = 0; i < 3; i++) {
      standIns.setOn(true);
      expect(standIns.apply()).toBe(true);
      expect([mesh.geometry, mesh.material]).toEqual([other.geometry, other.material]);
      standIns.restore();
      expect(mesh.geometry).toBe(own.geometry);
      expect(mesh.material).toBe(own.material);
      standIns.setOn(false);
      expect(standIns.apply()).toBe(false);
      expect(mesh.material).toBe(own.material);
      standIns.sceneChanged();
    }
    expect(make).toHaveBeenCalledTimes(1);
  });
});
