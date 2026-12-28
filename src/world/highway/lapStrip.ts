import { BufferAttribute, BufferGeometry, Mesh, type Material, type Object3D } from 'three';
import { LAYER } from '../../core/stages';

/** One point of a cross-section. `a` and `b` go to the shader as the attribute aRoad. */
export interface StripPoint {
  x: number;
  y: number;
  a: number;
  b: number;
}

export interface StripPlan {
  /** Metres between cross-sections; divides the lap. */
  readonly step: number;
  readonly columns: number;
  /** Corners across the strip stay sharp. Along the road it is always smooth. */
  readonly hard?: boolean;
  /** Fills in one point of the section at s, left to right as seen when driving. */
  point(s: number, column: number, out: StripPoint): void;
}

/**
 * A surface that runs along the whole lap, built once. Driving only moves the window of rows that is drawn,
 * so nothing is uploaded on the way and nothing can pop in.
 *
 * Several plans with the same step, that look alike, make one surface and one draw: their cross-sections lie side by side
 * in each row, with nothing between them.
 */
export class LapStrip {
  readonly mesh: Mesh;
  private readonly step: number;
  private readonly perRow: number;
  /** Points in one cross-section, for each plan. */
  private readonly widths: readonly number[];

  constructor(
    parent: Object3D,
    lap: number,
    private readonly view: { readonly ahead: number; readonly behind: number },
    plan: StripPlan | readonly StripPlan[],
    material: Material,
    layer: number,
    /** Whether it throws a shadow. The ground never does. */
    shadow = true,
  ) {
    const plans: readonly StripPlan[] = 'point' in plan ? [plan] : plan;
    const { step } = plans[0]!;
    if (plans.some((p) => p.step !== step)) throw new Error('Strips drawn together need the same step');
    this.step = step;
    const rows = Math.ceil((lap + view.ahead + view.behind) / step) + 2;
    this.widths = plans.map((p) => (p.hard ? (p.columns - 1) * 2 : p.columns));
    const width = this.widths.reduce((a, b) => a + b, 0);
    const position = new Float32Array(rows * width * 3);
    const normal = new Float32Array(rows * width * 3);
    const road = new Float32Array(rows * width * 2);
    this.perRow = plans.reduce((sum, p) => sum + (p.columns - 1) * 6, 0);
    const index = new Uint32Array((rows - 1) * this.perRow);
    /** Where the plan begins in a row of points, and in a row of indices. */
    let first = 0;
    let firstIndex = 0;
    for (const [part, plan] of plans.entries()) {
      const { columns } = plan;
      const bands = columns - 1;
      const line = (s: number) => {
        const at = ((s % lap) + lap) % lap;
        return Array.from({ length: columns }, (_, c) => {
          const p = { x: 0, y: 0, a: 0, b: 0 };
          plan.point(at, c, p);
          return p;
        });
      };
      let before = line(-step);
      let here = line(0);
      for (let r = 0; r < rows; r++) {
        const after = line((r + 1) * step);
        const put = (vertex: number, c: number, left: number, right: number) => {
          const p = here[c]!;
          const l = here[left]!;
          const q = here[right]!;
          // Tangent across times tangent along (-z).
          const ax = q.x - l.x;
          const ay = q.y - l.y;
          const run = 2 * step;
          const slope = after[c]!.y - before[c]!.y - (ay / (ax || 1e-3)) * (after[c]!.x - before[c]!.x);
          const n = [-ay * run, ax * run, slope * ax];
          const size = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
          const o = r * width + first + vertex;
          position.set([p.x, p.y, -r * step], o * 3);
          normal.set([n[0]! / size, n[1]! / size, n[2]! / size], o * 3);
          road.set([p.a, p.b], o * 2);
        };
        if (plan.hard) {
          for (let c = 0; c < bands; c++) {
            put(c * 2, c, c, c + 1);
            put(c * 2 + 1, c + 1, c, c + 1);
          }
        } else for (let c = 0; c < columns; c++) put(c, c, Math.max(0, c - 1), Math.min(columns - 1, c + 1));
        before = here;
        here = after;
      }
      for (let r = 0; r < rows - 1; r++) {
        let i = r * this.perRow + firstIndex;
        for (let c = 0; c < bands; c++) {
          const a = r * width + first + (plan.hard ? c * 2 : c);
          const d = a + width;
          index.set([a, a + 1, d + 1, a, d + 1, d], i);
          i += 6;
        }
      }
      first += this.widths[part]!;
      firstIndex += bands * 6;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(normal, 3));
    geometry.setAttribute('aRoad', new BufferAttribute(road, 2));
    geometry.setIndex(new BufferAttribute(index, 1));
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(layer);
    // Render leaves a mesh alone that has chosen: this one takes shadows and throws none.
    this.mesh.receiveShadow = layer === LAYER.GROUND || !shadow;
    parent.add(this.mesh);
  }

  /** Which of the plans the point with this number of the geometry belongs to. */
  planOf(vertex: number): number {
    let left = vertex % this.widths.reduce((a, b) => a + b, 0);
    return this.widths.findIndex((width) => (left -= width) < 0);
  }

  /** `lapStart` is the render z of the start of the lap that `from` belongs to; `from` is where the view starts within that lap. */
  show(lapStart: number, from: number): void {
    const first = Math.floor(from / this.step);
    const count = Math.ceil((this.view.ahead + this.view.behind) / this.step) + 1;
    this.mesh.geometry.setDrawRange(first * this.perRow, count * this.perRow);
    this.mesh.position.z = lapStart;
  }
}
