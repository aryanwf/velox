import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Box3, BufferGeometry, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { partsOf, reachOf, STYLE, TAGS, withParts, type Part } from '../../src/vehicles/trafficParts';

const spec = (name: string) => TRAFFIC_SPECS.find((v) => v.name === name)!;
const triangles = (parts: readonly Part[]) => parts.reduce((sum, { geometry }) => sum + (geometry.index ?? geometry.getAttribute('position')).count / 3, 0);
const boxOf = (parts: readonly Part[]) => parts.reduce((box, { geometry }) => box.union(new Box3().setFromBufferAttribute(geometry.getAttribute('position') as never)), new Box3());

/** The parts of each style, by the body that carries them. */
const STYLED = [
  { body: 'sedan', type: 'taxi', style: STYLE.taxi },
  { body: 'van', type: 'icecream', style: STYLE.icecream },
  { body: 'pickup', type: 'towtruck', style: STYLE.towtruck },
] as const;

async function load(name: string) {
  const file = readFileSync(`src/vehicles/assets/traffic/${name}.glb`);
  const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
  return { scale: scene.children[0]!.scale.x, parts: new Map(scene.children.map((node) => [node.name, (node as Mesh).geometry])) };
}

describe('parts that styles of traffic add to a body', () => {
  for (const { body, type, style } of STYLED) {
    it(`fit the ${type}`, () => {
      for (const level of [0, 1, 2]) {
        const parts = partsOf(body, level).filter((p) => p.style === style);
        const { min, max } = boxOf(parts);
        // The roof sign, the cone or the crane is what the height of the type takes in.
        expect(max.y).toBeLessThanOrEqual(spec(type).height + 0.02);
        expect(min.y).toBeGreaterThan(0.05);
        expect(Math.max(-min.x, max.x)).toBeLessThan(spec(type).width / 2 + 0.35);
      }
    });

    it(`are lighter further away on the ${type}`, () => {
      const [near, middle, far] = [0, 1, 2].map((level) => triangles(partsOf(body, level))) as [number, number, number];
      // The bodies themselves have about 16,000.
      expect(near).toBeLessThan(6000);
      expect(middle).toBeLessThan(near);
      expect(far).toBeLessThan(middle / 2);
    });
  }

  it('leave the other bodies alone', () => {
    for (const body of ['coupe', 'suv', 'truck', 'lorry', 'trailer', 'police']) expect(partsOf(body, 0)).toEqual([]);
  });

  it('keep the body as it was and tag what they append', async () => {
    const { scale, parts } = await load('van');
    const source = parts.get('van_2')!;
    const added = partsOf('van', 2);
    const to = Math.max(scale, 1.001 * reachOf(added));
    expect(to).toBeGreaterThan(scale);
    const out = withParts(source, scale, to, added);
    const own = source.getAttribute('position').count;
    const count = out.getAttribute('position').count;
    expect(count).toBeGreaterThan(own);
    expect(out.index!.count).toBe(source.index!.count + 3 * triangles(added));
    const [a, b] = [new Vector3(), new Vector3()];
    for (let i = 0; i < own; i++) {
      a.fromBufferAttribute(source.getAttribute('position'), i).multiplyScalar(scale);
      b.fromBufferAttribute(out.getAttribute('position'), i).multiplyScalar(to);
      expect(a.distanceTo(b)).toBeLessThan(2e-4);
      expect(out.getAttribute('_extra').getX(i)).toBe(source.getAttribute('_extra').getX(i));
      expect(out.getAttribute('_col').getW(i)).toBe(source.getAttribute('_col').getW(i));
    }
    for (let i = own; i < count; i++) expect(Math.round(-out.getAttribute('_extra').getX(i) * TAGS)).toBe(STYLE.icecream);
    for (const index of out.index!.array) expect(index).toBeLessThan(count);
  });

  it('use no kind that the shader does not know', () => {
    for (const body of ['sedan', 'van', 'pickup']) for (const { surface } of partsOf(body, 0)) expect([0, 3, 9, 12]).toContain(surface[4]);
  });

  it('can rewrite the glass of a body at the scale of its parts', async () => {
    const { scale, parts } = await load('van');
    const glass = parts.get('van_0_glass') as BufferGeometry;
    const out = withParts(glass, scale, scale * 2, []);
    expect(out.getAttribute('position').count).toBe(glass.getAttribute('position').count);
    expect(out.getAttribute('position').getX(0) * 2).toBeCloseTo(glass.getAttribute('position').getX(0), 3);
  });
});
