import { BufferAttribute, BufferGeometry, InterleavedBufferAttribute, MathUtils, type Mesh } from 'three';

/** One geometry as plain floats, with exactly the attributes the paint reads. Compressed files store them packed. */
export function plain(mesh: Mesh): BufferGeometry {
  mesh.updateMatrix();
  const out = new BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['uv1', 2], ['uv2', 2]] as const) {
    const from = mesh.geometry.getAttribute(name);
    const count = mesh.geometry.getAttribute('position').count;
    const data = new Float32Array(count * size);
    if (from) {
      // Straight from the array: getComponent() for every number is several times slower.
      const interleaved = from instanceof InterleavedBufferAttribute;
      const array = interleaved ? from.data.array : from.array;
      const stride = interleaved ? from.data.stride : from.itemSize;
      const offset = interleaved ? from.offset : 0;
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < size; k++) {
          const value = array[i * stride + offset + k]!;
          data[i * size + k] = from.normalized ? MathUtils.denormalize(value, array as Float32Array) : value;
        }
      }
    }
    out.setAttribute(name, new BufferAttribute(data, size));
  }
  out.setIndex(mesh.geometry.index!.clone());
  return out.applyMatrix4(mesh.matrix);
}
