import { BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedMesh, MeshBasicMaterial, Scene } from 'three';
// The part of three.js that sends attributes to the graphics card, as the renderer uses it.
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js';
import { describe, expect, it, vi } from 'vitest';
import { LightRegistry } from '../../src/core/lights';
import { Rng } from '../../src/core/rng';
import { LAYER } from '../../src/core/stages';
import type { GameContext, OncomingVehicle, ParkedVehicle } from '../../src/core/types';
import { longDrive } from '../longDrive';
import { allCars } from './carFiles';

// The models are files that only a browser loads: small stand-ins with the same names and attributes.
vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => {
  const three = await import('three');
  const shape = () => {
    const geometry = new three.BoxGeometry(0.1, 0.1, 0.1);
    const count = geometry.getAttribute('position').count;
    for (const [name, size] of [['_col', 4], ['_mat', 4], ['_glow', 1], ['_extra', 1]] as const) {
      geometry.setAttribute(name, new three.BufferAttribute(new Float32Array(count * size), size));
    }
    return geometry;
  };
  const wheels = ['coupe', 'sedan', 'suv', 'van', 'heavy', 'dual'].map((design) => `wheel_${design}`);
  const car = ['mid', 'far'].flatMap((level) => ['body', 'glass', 'decal_body', 'rims_stock_F', 'rims_stock_R', 'tyres_stock_F', 'tyres_rally_R', 'caliper_F', 'flap_R'].map((part) => `${level}_${part}`));
  return {
    GLTFLoader: class {
      setMeshoptDecoder() {
        return this;
      }
      async loadAsync(url: string) {
        const file = /([a-z0-9]+)\.glb/.exec(url)![1]!;
        const names = url.includes('traffic') ? (file === 'wheels' ? wheels : ['0', '0_glass', '1', '2'].map((part) => `${file}_${part}`)) : car;
        const scene = new three.Group();
        for (const name of names) {
          const mesh = new three.Mesh(shape());
          mesh.name = name;
          scene.add(mesh);
        }
        return { scene };
      }
    },
  };
});

/** A canvas that takes every drawing call and draws nothing. */
const context: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : context), apply: () => context, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
vi.stubGlobal('matchMedia', () => ({ matches: false }));

/** Buffers that keep what they are sent. */
function card() {
  let bound: { data: Float32Array } | null = null;
  const sent = { bytes: 0 };
  const gl = {
    ARRAY_BUFFER: 0x8892,
    FLOAT: 0x1406,
    createBuffer: () => ({ data: new Float32Array(0) }),
    bindBuffer: (_: number, buffer: { data: Float32Array }) => (bound = buffer),
    bufferData: (_: number, array: Float32Array) => {
      bound!.data = array.slice();
      sent.bytes += array.byteLength;
    },
    bufferSubData: (_: number, offset: number, array: Float32Array, from = 0, count = array.length) => {
      bound!.data.set(array.subarray(from, from + count), offset / array.BYTES_PER_ELEMENT);
      sent.bytes += count * array.BYTES_PER_ELEMENT;
    },
    deleteBuffer: () => {},
  };
  return { gl, sent, attributes: new WebGLAttributes(gl as unknown as WebGL2RenderingContext) };
}

describe('instance data on the graphics card', () => {
  it('is what the game holds, for every car that is drawn, through a long drive', async () => {
    const { createTraffic } = await import('../../src/vehicles/traffic');
    const { createRivals } = await import('../../src/vehicles/rivals');
    const { CAR_MODELS } = await import('../../src/vehicles/carModels');
    await allCars();

    const drive = longDrive();
    const scene = new Scene();
    const ctx = {
      scene,
      space: drive.space,
      track: drive.track,
      bus: drive.bus,
      lights: new LightRegistry(),
      preferences: { reducedMotion: 'off' },
      surfaces: { standard: () => new MeshBasicMaterial() },
    } as unknown as GameContext;
    const rivals = createRivals(ctx, CAR_MODELS);
    const traffic = await createTraffic(ctx, 64);
    const meshes = scene.children as InstancedMesh[];
    expect(meshes.every((mesh) => mesh instanceof InstancedMesh)).toBe(true);

    const { gl, sent, attributes } = card();
    const known = new WeakSet<BufferGeometry>();
    const rng = new Rng(3);
    const parked: ParkedVehicle[] = Array.from({ length: 40 }, (_, i) => ({ s: i * 45, x: i % 2 ? 9 : -9, y: 0, yaw: i, type: i % 5, variant: (i * 0.137) % 1 }));
    const oncoming: OncomingVehicle[] = [];
    let whole = 0;
    let checked = 0;
    let caughtUp = 0;
    const missed = new Map<InstancedMesh, number>();

    for (const { frame, part, index } of drive.frames()) {
      const s = frame.sim.player.s;
      oncoming.length = 0;
      for (let i = 0; i < 6; i++) oncoming.push({ s: s + ((i * 37 - frame.time * 30) % 200), x: -12, yaw: Math.PI, type: i % 5, variant: i / 7 });
      traffic(frame, parked, index % 900 < 450 ? oncoming : []);
      rivals({ ...frame, sim: { ...frame.sim, rivals: frame.sim.rivals.filter(({ kind }) => kind !== 'police') } }, 'h7');

      for (const [n, mesh] of meshes.entries()) {
        const instanced: BufferAttribute[] = [...Object.values(mesh.geometry.attributes).filter((a): a is InstancedBufferAttribute => a instanceof InstancedBufferAttribute), mesh.instanceMatrix];
        const bytes = instanced.reduce((sum, a) => sum + a.array.byteLength, 0);
        // Now and then a shape is thrown out, as with cars that leave the field, and has to be sent anew.
        if (rng.chance(0.0004)) mesh.geometry.dispose();
        if (!mesh.visible) continue;
        // Plain: all of it, every frame it is filled.
        whole += bytes;
        // The mirror's cars are not drawn while the road is dry, and others are left out for a while.
        const hidden = mesh.layers.mask === 1 << LAYER.REFLECTION_ONLY ? Math.floor(index / 400) % 2 === 0 : (Math.floor(index / 150) + n) % 11 === 0 || rng.chance(0.05);
        if (hidden) {
          missed.set(mesh, (missed.get(mesh) ?? 0) + 1);
          continue;
        }
        const { geometry } = mesh;
        if (!known.has(geometry)) {
          known.add(geometry);
          geometry.addEventListener('dispose', () => Object.values(geometry.attributes).forEach((a) => attributes.remove(a as BufferAttribute)));
        }
        for (const attribute of instanced) {
          attributes.update(attribute, gl.ARRAY_BUFFER);
          const held = (attributes.get(attribute) as unknown as { buffer: { data: Float32Array } }).buffer.data;
          const used = mesh.count * attribute.itemSize;
          for (let i = 0; i < used; i++) {
            if (held[i] !== attribute.array[i]) expect.fail(`frame ${index}, ${part}: ${mesh.name} holds an old value of instance ${Math.floor(i / attribute.itemSize)}`);
          }
          checked += used;
        }
        if ((missed.get(mesh) ?? 0) > 100) caughtUp++;
        missed.delete(mesh);
      }
    }
    expect(checked).toBeGreaterThan(1_000_000);
    expect(caughtUp).toBeGreaterThan(10);
    expect(sent.bytes).toBeLessThan(whole / 3);
  }, 300_000);
});
