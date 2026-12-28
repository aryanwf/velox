import { BoxGeometry, MeshBasicMaterial, MeshDepthMaterial, Scene, type BufferGeometry, type InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { LAYER } from '../../src/core/stages';
import { loadTrack } from '../../src/core/tracks';
import { LapProps, type Prop } from '../../src/world/highway/lapProps';
import { LapStrip, type StripPlan } from '../../src/world/highway/lapStrip';
import { VIEW } from '../../src/world/highway/section';

const lap = loadTrack('varnmoor').length;

/** The triangles in the window of rows that is drawn, each as its corners with all they carry. */
function triangles(strip: LapStrip): string[] {
  const { geometry } = strip.mesh;
  const index = geometry.index!;
  const { start, count } = geometry.drawRange;
  const corner = (i: number) =>
    ['position', 'normal', 'aRoad'].map((name) => {
      const attribute = geometry.getAttribute(name);
      return Array.from({ length: attribute.itemSize }, (_, k) => attribute.getComponent(index.getX(i), k)).join(',');
    }).join(' ');
  return Array.from({ length: count / 3 }, (_, t) => [0, 1, 2].map((k) => corner(start + t * 3 + k)).join(' | '));
}

describe('strips drawn together', () => {
  const plan = (middle: number, columns: number, hard: boolean): StripPlan => ({
    step: 8,
    columns,
    hard,
    point(s, column, out) {
      out.x = middle + column;
      out.y = Math.sin((s / lap) * 40 * Math.PI) + column * column * 0.1;
      out.a = column;
      out.b = middle;
    },
  });
  const plans = [plan(-9, 4, false), plan(3, 7, false), plan(20, 3, true)];
  const view = { ahead: 400, behind: 96 };
  const material = new MeshBasicMaterial();
  const make = (of: StripPlan | StripPlan[]) => new LapStrip(new Scene(), lap, view, of, material, LAYER.GROUND);
  const one = make(plans);
  const each = plans.map(make);

  it('have the triangles of the single ones, wherever the player is', () => {
    for (const from of [0, 4000, lap - 3]) {
      for (const strip of [one, ...each]) strip.show(-64, from);
      expect(triangles(one).sort()).toEqual(each.flatMap(triangles).sort());
      expect(one.mesh.position.z).toBe(each[0]!.mesh.position.z);
    }
  });

  it('know which plan a point belongs to', () => {
    const widths = [4, 7, 4];
    const row = [...widths.entries()].flatMap(([part, width]) => Array<number>(width).fill(part));
    expect(Array.from({ length: row.length * 2 }, (_, i) => one.planOf(i))).toEqual([...row, ...row]);
  });

  it('must have the same step', () => {
    expect(() => make([plans[0]!, { ...plans[1]!, step: 4 }])).toThrow();
  });
});

describe('the buffers of a strip', () => {
  const view = { ahead: 400, behind: 96 };
  const plans: StripPlan[] = [false, true].map((hard) => ({
    step: 8,
    columns: 5,
    hard,
    point(s, column, out) {
      out.x = column * column - 6 + Math.sin(s / 40 + column);
      out.y = Math.cos(s / 23) * column;
      // Left as it comes where there is nothing to say.
      if (column % 2 === 0) out.a = s + column;
    },
  }));

  it('hold every point where its plan puts it, with the normal from its neighbours, to the last bit', () => {
    const { geometry } = new LapStrip(new Scene(), lap, view, plans, new MeshBasicMaterial(), LAYER.GROUND).mesh;
    const position: number[] = [];
    const normal: number[] = [];
    const road: number[] = [];
    const at = (plan: StripPlan, row: number, column: number) => {
      const out = { x: 0, y: 0, a: 0, b: 0 };
      plan.point((((row * plan.step) % lap) + lap) % lap, column, out);
      return out;
    };
    const rows = Math.ceil((lap + view.ahead + view.behind) / 8) + 2;
    for (let r = 0; r < rows; r++) {
      for (const plan of plans) {
        // Each corner of a sharp strip has two points, one for the band on either side.
        const points = plan.hard
          ? [0, 1, 2, 3].flatMap((c) => [[c, c, c + 1], [c + 1, c, c + 1]])
          : [0, 1, 2, 3, 4].map((c) => [c, Math.max(0, c - 1), Math.min(4, c + 1)]);
        for (const [c, left, right] of points as [number, number, number][]) {
          const p = at(plan, r, c);
          const [l, q, before, after] = [at(plan, r, left), at(plan, r, right), at(plan, r - 1, c), at(plan, r + 1, c)];
          const [ax, ay] = [q.x - l.x, q.y - l.y];
          const slope = after.y - before.y - (ay / (ax || 1e-3)) * (after.x - before.x);
          const n = [-ay * 16, ax * 16, slope * ax] as const;
          const size = Math.hypot(...n) || 1;
          position.push(p.x, p.y, -r * 8);
          normal.push(n[0] / size, n[1] / size, n[2] / size);
          road.push(p.a, p.b);
        }
      }
    }
    for (const [name, expected] of [['position', position], ['normal', normal], ['aRoad', road]] as const) {
      const bits = new Uint32Array(geometry.getAttribute(name).array.buffer);
      const want = new Uint32Array(new Float32Array(expected).buffer);
      expect(bits.length, name).toBe(want.length);
      expect(bits.findIndex((value, i) => value !== want[i]), name).toBe(-1);
    }
  });
});

describe('props along the lap, drawn together', () => {
  const reach = 2300;
  const props: Prop[] = [];
  // Unevenly spread, with empty stretches, up to the very end of the lap.
  for (let s = 3; s < lap; s += 17 + (props.length % 7) * 23) if (s % 5000 > 700) props.push({ s, x: props.length % 9, y: 1 });
  props.push({ s: lap - 1, x: 2 });

  /** What the blocks would show, each with its own draw: where every thing is, and what it shows up in. */
  function expected(from: number, lapStart: number, layer: number, tall: boolean, shadows: boolean, length: number): string[] {
    const out: string[] = [];
    for (const prop of props) {
      const start = Math.floor(prop.s / 256) * 256;
      const at = start + 256 + length < from ? start + lap : start;
      if (at > from + reach) continue;
      const z = lapStart - at + (start - prop.s);
      const seen = layer !== LAYER.DETAIL || at < from + VIEW.behind + 170 ? layer : LAYER.DETAIL_NO_REFLECT;
      const casts = shadows && at < from + VIEW.behind + (tall ? 420 : 130);
      out.push(`${prop.x} ${z.toFixed(1)} ${seen} ${casts}`);
    }
    return out.sort();
  }

  const shown = (scene: Scene, shadows: boolean): string[] =>
    (scene.children as InstancedMesh[])
      .filter((mesh) => mesh.visible)
      .flatMap((mesh) =>
        Array.from({ length: mesh.count }, (_, i) => {
          const at = mesh.instanceMatrix.array;
          return `${at[i * 16 + 12]} ${(mesh.position.z + at[i * 16 + 14]!).toFixed(1)} ${Math.log2(mesh.layers.mask)} ${shadows && mesh.castShadow}`;
        }),
      )
      .sort();

  const cases = [
    { layer: LAYER.DETAIL, height: 12, shadows: false, length: 0 },
    { layer: LAYER.DETAIL, height: 12, shadows: true, length: 0 },
    { layer: LAYER.DETAIL_NO_REFLECT, height: 1, shadows: true, length: 0 },
    { layer: LAYER.DETAIL, height: 1, shadows: true, length: 300 },
    { layer: LAYER.GROUND, height: 1, shadows: false, length: 700 },
  ] as const;

  it.each(cases)('show what the blocks showed: %o', ({ layer, height, shadows, length }) => {
    const scene = new Scene();
    const geometry: BufferGeometry = new BoxGeometry(1, height * 2, 1);
    const lit = new LapProps(scene, lap, reach, geometry, new MeshBasicMaterial(), layer, props, 'test', length);
    const meshes = scene.children as InstancedMesh[];
    // As render does with the sun up.
    if (shadows) for (const mesh of meshes) mesh.customDepthMaterial = new MeshDepthMaterial();
    const buffers = meshes.map((mesh) => mesh.instanceMatrix.array);
    let sends = 0;
    let before = 0;
    // Twice round, in steps that are no whole number of metres.
    for (let s = -96; s < lap * 2; s += 37.3) {
      const lapStart = Math.floor(s / lap) * lap;
      lit.show(-lapStart, s - lapStart);
      expect(shown(scene, shadows)).toEqual(expected(s - lapStart, -lapStart, layer, height > 2.5, shadows, length));
      const now = meshes.reduce((sum, mesh) => sum + mesh.instanceMatrix.version, 0);
      if (now !== before) sends++;
      before = now;
    }
    expect(meshes.length).toBeLessThanOrEqual(3);
    // The buffers stay as they are made, and are written only as blocks come and go.
    meshes.forEach((mesh, i) => expect(mesh.instanceMatrix.array).toBe(buffers[i]));
    expect(sends).toBeLessThan(((lap * 2) / 256) * 4);
  });
});
