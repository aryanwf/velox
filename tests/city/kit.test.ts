import { Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { ROAD } from '../../src/core/config';
import { TUNNEL } from '../../src/world/districts';
import { createKit, kitTriangles, LAMP_HEAD, thinnedPart, type KitName } from '../../src/world/kit';

const LIMITS: Record<KitName, number> = {
  box: 12,
  strip: 68,
  beam: 68,
  lightStrip: 48,
  pipe: 16,
  pipeBracket: 60,
  acUnit: 140,
  balcony: 260,
  fireEscape: 320,
  louvre: 60,
  duct: 60,
  awning: 30,
  waterTank: 260,
  roofUnit: 150,
  antenna: 80,
  roofHut: 50,
  lamp: 200,
  bollard: 60,
  gantry: 820,
  footbridge: 500,
  cables: 340,
  bin: 80,
  cabinet: 80,
  standpipe: 80,
  newsbox: 80,
  dumpster: 60,
  barrier: 90,
  adPanel: 160,
  shelter: 180,
  kiosk: 200,
  treePlanter: 250,
  guardRail: 120,
  jersey: 50,
  hoarding: 70,
  cone: 70,
  pipeBridge: 300,
  lightString: 200,
  signGantry: 560,
  tunnelSection: 200,
  tunnelPortal: 120,
  laneSignal: 330,
  orrery: 7000,
  exitDoor: 130,
  conveyor: 260,
  pipeRack: 260,
  gatehouse: 110,
  pallets: 240,
  sosPoint: 90,
  jetFan: 160,
  parapet: 40,
  noiseWall: 50,
  scaffold: 80,
  fence: 110,
  container: 90,
  silo: 330,
  tank: 320,
  chimney: 300,
  crane: 1100,
  rumble: 40,
  tyreWall: 620,
  catchFence: 100,
  chevronL: 40,
  chevronR: 40,
  brake1: 40,
  brake2: 40,
  brake3: 40,
  startGantry: 260,
  startLine: 100,
  gridBox: 6,
  grandstand: 120,
  crowd: 1400,
};

const GROUND: KitName[] = [
  'pipe', 'duct', 'waterTank', 'roofUnit', 'antenna', 'roofHut', 'lamp', 'bollard', 'gantry', 'footbridge',
  'bin', 'cabinet', 'standpipe', 'newsbox', 'dumpster', 'barrier', 'adPanel', 'shelter', 'kiosk', 'treePlanter',
  'guardRail', 'jersey', 'hoarding', 'cone', 'pipeBridge', 'signGantry', 'tunnelSection',
  'tunnelPortal', 'laneSignal', 'jetFan', 'noiseWall', 'scaffold', 'fence', 'container', 'conveyor', 'pipeRack', 'gatehouse', 'pallets', 'silo', 'tank', 'chimney', 'crane',
  'rumble', 'tyreWall', 'catchFence', 'chevronL', 'chevronR', 'brake1', 'brake2', 'brake3', 'startGantry', 'startLine', 'gridBox', 'grandstand', 'crowd',
];

const WALL: KitName[] = ['pipeBracket', 'acUnit', 'balcony', 'fireEscape', 'louvre', 'duct', 'awning', 'exitDoor', 'sosPoint'];

/** Strongest emissive value of each lit part. */
const LIT: Partial<Record<KitName, number>> = {
  antenna: 3, lamp: 9, bollard: 4, gantry: 3.4, footbridge: 5, barrier: 4, adPanel: 0.9, shelter: 4, kiosk: 1.5,
  guardRail: 1.6, jersey: 3, hoarding: 4, lightString: 6, lightStrip: 3, tunnelSection: 7,
  tunnelPortal: 5, laneSignal: 3.4, orrery: 3, exitDoor: 3, sosPoint: 4, conveyor: 2, pipeRack: 4, gatehouse: 2.2, parapet: 3, silo: 4, chimney: 5, crane: 5,
  chevronL: 1.7, chevronR: 1.7, brake1: 0.9, brake2: 0.9, brake3: 0.9, startGantry: 5, grandstand: 5,
};

const kit = createKit();
const names = Object.keys(LIMITS) as KitName[];

function triangles(geometry: BufferGeometry): Vector3[][] {
  const position = geometry.getAttribute('position');
  return Array.from({ length: position.count / 3 }, (_, t) =>
    [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position, t * 3 + k)),
  );
}

describe('street kit', () => {
  it('has exactly the listed parts', () => {
    expect(Object.keys(kit).sort()).toEqual([...names].sort());
  });

  it.each(names)('%s is well formed', (name) => {
    const geometry = kit[name];
    expect(Object.keys(geometry.attributes).sort()).toEqual(['color', 'kit', 'normal', 'position']);
    expect(kitTriangles(geometry)).toBeLessThanOrEqual(LIMITS[name]);
    const { position, normal, color, kit: data } = geometry.attributes;
    expect([position.itemSize, normal.itemSize, color.itemSize, data.itemSize]).toEqual([3, 3, 3, 2]);
    for (const attribute of [position, normal, color, data]) {
      expect(attribute.count).toBe(position.count);
      expect(Array.from(attribute.array).every(Number.isFinite)).toBe(true);
    }
    const n = new Vector3();
    let strongest = 0;
    for (let i = 0; i < position.count; i++) {
      expect(n.fromBufferAttribute(normal, i).length()).toBeCloseTo(1, 4);
      expect([0, 1, 2, 3, 4, 5, 6, 7]).toContain(data.getX(i));
      strongest = Math.max(strongest, data.getY(i));
    }
    expect(strongest).toBeCloseTo(LIT[name] ?? 0, 5);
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
