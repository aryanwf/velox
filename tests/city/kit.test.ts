import { Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { ROAD } from '../../src/core/config';
import { TUNNEL } from '../../src/world/districts';
import { createKit, kitTriangles, LAMP_HEAD, thinnedPart, type KitName } from '../../src/world/kit';

/** Triangles that the few big parts may have; every other part is placed often and stays below `SMALL`. */
const BIG: Partial<Record<KitName, number>> = { orrery: 7000, crowd: 1400, crane: 1100 };
const SMALL = 900;

const GROUND: KitName[] = [
  'pipe', 'duct', 'waterTank', 'roofUnit', 'antenna', 'roofHut', 'lamp', 'bollard', 'gantry', 'footbridge',
  'bin', 'cabinet', 'standpipe', 'newsbox', 'dumpster', 'barrier', 'adPanel', 'shelter', 'kiosk', 'treePlanter',
  'guardRail', 'jersey', 'hoarding', 'cone', 'pipeBridge', 'signGantry', 'tunnelSection',
  'tunnelPortal', 'laneSignal', 'jetFan', 'noiseWall', 'scaffold', 'fence', 'container', 'conveyor', 'pipeRack', 'gatehouse', 'pallets', 'silo', 'tank', 'chimney', 'crane',
  'rumble', 'tyreWall', 'catchFence', 'chevronL', 'chevronR', 'brake1', 'brake2', 'brake3', 'startGantry', 'startLine', 'gridBox', 'grandstand', 'crowd',
];

const WALL: KitName[] = ['pipeBracket', 'acUnit', 'balcony', 'fireEscape', 'louvre', 'duct', 'awning', 'exitDoor', 'sosPoint'];

const kit = createKit();
const names = Object.keys(kit) as KitName[];

function triangles(geometry: BufferGeometry): Vector3[][] {
  const position = geometry.getAttribute('position');
  return Array.from({ length: position.count / 3 }, (_, t) =>
    [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position, t * 3 + k)),
  );
}

describe('street kit', () => {
  it.each(names)('%s is well formed and light', (name) => {
    const geometry = kit[name];
    expect(kitTriangles(geometry)).toBeLessThanOrEqual(BIG[name] ?? SMALL);
    const { position, normal, color, kit: data } = geometry.attributes;
    for (const attribute of [position, normal, color, data]) {
      expect(attribute.count).toBe(position.count);
      expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
    }
    const n = new Vector3();
    for (let i = 0; i < position.count; i++) expect(n.fromBufferAttribute(normal, i).length()).toBeCloseTo(1, 4);
  });

  it.each(names)('%s has no degenerate triangles and winds with its normals', (name) => {
    const normal = kit[name].getAttribute('normal');
    const n = new Vector3();
    triangles(kit[name]).forEach(([a, b, c], t) => {
      const cross = b.clone().sub(a).cross(c.clone().sub(a));
      expect(cross.length()).toBeGreaterThan(1e-7);
      cross.normalize();
      for (let k = 0; k < 3; k++) expect(cross.dot(n.fromBufferAttribute(normal, t * 3 + k))).toBeGreaterThan(0.2);
    });
  });

  it('faces outwards on convex parts', () => {
    for (const name of ['box', 'pipe', 'bollard'] as const) {
      const centre = kit[name].boundingBox!.getCenter(new Vector3());
      const normal = kit[name].getAttribute('normal');
      triangles(kit[name]).forEach(([a], t) => {
        expect(a.sub(centre).dot(new Vector3().fromBufferAttribute(normal, t * 3))).toBeGreaterThan(0);
      });
    }
  });

  it('keeps ground props above the ground and wall parts out of the wall', () => {
    for (const name of GROUND) expect(kit[name].boundingBox!.min.y, name).toBeGreaterThanOrEqual(0);
    // Bars that end in the wall may poke in by their own thickness.
    for (const name of WALL) expect(kit[name].boundingBox!.min.x, name).toBeGreaterThanOrEqual(-0.03);
  });

  it('leaves the road clear', () => {
    for (const name of ['gantry', 'signGantry', 'footbridge', 'pipeBridge', 'conveyor', 'tunnelSection', 'tunnelPortal', 'laneSignal', 'jetFan', 'startGantry'] as const) {
      for (const points of triangles(kit[name])) {
        const xs = points.map((p) => p.x);
        if (Math.min(...xs) >= ROAD.halfWidth || Math.max(...xs) <= -ROAD.halfWidth) continue;
        expect(Math.min(...points.map((p) => p.y)), name).toBeGreaterThanOrEqual(ROAD.clearance);
      }
    }
  });

  it('shows the tunnel lining from within', () => {
    const normal = kit.tunnelSection.getAttribute('normal');
    triangles(kit.tunnelSection).forEach((points, t) => {
      const n = new Vector3().fromBufferAttribute(normal, t * 3);
      if (points.every((p) => Math.abs(p.x) > TUNNEL.wall - 0.001)) expect(n.x * points[0]!.x).toBeLessThan(0);
      if (points.every((p) => p.y > TUNNEL.crown - 0.001)) expect(n.y).toBeLessThan(0);
    });
  });

  it('puts LAMP_HEAD in the middle of the lit underside', () => {
    const { position, kit: data } = kit.lamp.attributes;
    const lit = Array.from({ length: position.count }, (_, i) => i).filter((i) => data.getY(i) > 0);
    const xs = lit.map((i) => position.getX(i));
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(LAMP_HEAD[0], 5);
    expect(Math.min(...lit.map((i) => position.getY(i)))).toBeCloseTo(LAMP_HEAD[1], 5);
  });
});

describe('a part thinned for the reflections', () => {
  const kit = createKit();

  it('loses its thin bars and keeps everything that gives light', () => {
    const lit = (geometry: BufferGeometry) => {
      const glow = geometry.getAttribute('kit');
      return Array.from({ length: glow.count }, (_, i) => glow.getY(i)).filter((g) => g > 0).length;
    };
    for (const name of ['balcony', 'fireEscape'] as const) {
      const thinned = thinnedPart(kit[name])!;
      expect(kitTriangles(thinned), name).toBeLessThanOrEqual(kitTriangles(kit[name]) * 0.8);
      expect(thinned.boundingSphere!.radius, name).toBeCloseTo(kit[name].boundingSphere!.radius, 0);
    }
    for (const [name, geometry] of Object.entries(kit)) {
      const thinned = geometry.getAttribute('kit') && thinnedPart(geometry);
      if (thinned) expect(lit(thinned), name).toBe(lit(geometry));
    }
  });

  it('leaves a part alone where there is little to take, or too much', () => {
    for (const name of ['box', 'strip', 'beam', 'lightStrip', 'cone', 'standpipe'] as const) expect(thinnedPart(kit[name]), name).toBeNull();
  });
});
