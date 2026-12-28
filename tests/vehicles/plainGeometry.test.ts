import { BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Mesh } from 'three';
import { expect, it } from 'vitest';
import { plain } from '../../src/vehicles/plainGeometry';

it('unpacks packed attributes to the floats that getComponent() gives', () => {
  // As the compressed models store them: normalised integers, several attributes in one buffer.
  const shared = new InterleavedBuffer(Int16Array.from({ length: 24 }, (_, i) => ((i * 7919) % 65536) - 32768), 8);
  const source = new BufferGeometry();
  source.setAttribute('position', new InterleavedBufferAttribute(shared, 3, 0, true));
  source.setAttribute('normal', new InterleavedBufferAttribute(shared, 3, 4, true));
  source.setAttribute('uv', new BufferAttribute(Uint16Array.from([0, 1, 300, 4000, 65534, 65535]), 2, true));
  source.setAttribute('uv1', new BufferAttribute(Float32Array.from([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]), 2));
  source.setIndex([0, 1, 2]);
  const out = plain(new Mesh(source));
  for (const [name, size] of [['position', 3], ['uv', 2], ['uv1', 2], ['uv2', 2]] as const) {
    const from = source.getAttribute(name);
    const expected = Float32Array.from({ length: 3 * size }, (_, i) => (from ? from.getComponent(Math.floor(i / size), i % size) : 0));
    expect(out.getAttribute(name).array, name).toEqual(expected);
  }
  // Normals are brought to length one by applying the mesh's place, as before.
  const [x, y, z] = [0, 1, 2].map((k) => Math.fround(source.getAttribute('normal').getComponent(1, k))) as [number, number, number];
  expect(out.getAttribute('normal').getX(1)).toBeCloseTo(x / Math.hypot(x, y, z), 6);
});
