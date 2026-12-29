import { BoxGeometry, InstancedMesh, MeshBasicMaterial, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { ConeKnocks } from '../../src/core/cones';
import { shoulderCones, shoulderSites } from '../../src/core/motorway';
import { LAYER } from '../../src/core/stages';
import { loadTrack } from '../../src/core/tracks';
import { LapProps } from '../../src/world/highway/lapProps';
import { LooseCones } from '../../src/world/highway/looseCones';

const track = loadTrack('varnmoor');
const cones = shoulderCones(track);
const works = shoulderSites(track).find((s) => s.kind === 'works')!;

describe('knocked cones in the picture', () => {
  const scene = new Scene();
  const props = new LapProps(scene, track.length, 600, new BoxGeometry(), new MeshBasicMaterial(), LAYER.DETAIL_NO_REFLECT, cones, 'cones');
  const loose = new LooseCones(track, props);
  const knocks = new ConeKnocks();
  const meshes = scene.children as InstancedMesh[];
  const picture = () => meshes.flatMap((mesh) => Array.from((mesh.instanceMatrix.array as Float32Array).subarray(0, mesh.count * 16)));
  const changed = (before: number[]) => picture().reduce((sum, v, i) => sum + (i % 16 === 14 && v !== before[i] ? 1 : 0), 0);
  const show = (time: number, from = works.from - 100) => {
    props.show(0, from % track.length);
    loose.show(knocks, time, Math.floor(from / track.length));
  };

  it('are moved while the record holds, and put back exactly when it goes', () => {
    show(0);
    const standing = picture();
    knocks.add(works.cones[12]!.id, 0, 1, 30, 4, 4);
    knocks.add(works.cones[13]!.id, 0, 1.1, 30, -4, 4);
    // Not yet at the time on screen.
    show(0.9);
    expect(picture()).toEqual(standing);
    show(1.5);
    expect(changed(standing)).toBe(2);
    show(9);
    const lying = picture();
    show(9.1);
    expect(picture()).toEqual(lying);
    // Back to before the second one was hit.
    show(1.05);
    expect(changed(standing)).toBe(1);
    knocks.clear();
    show(9);
    expect(picture()).toEqual(standing);
  });

  it('are moved only on the lap on which they were hit, also after the draws are filled anew', () => {
    knocks.add(works.cones[12]!.id, 1, 1, 30, 4, 4);
    show(9);
    const standing = picture();
    show(9, works.from - 100 + track.length);
    expect(changed(standing)).toBe(1);
    show(9, works.from - 400 + track.length);
    show(9, works.from - 100);
    expect(picture()).toEqual(standing);
  });
});
