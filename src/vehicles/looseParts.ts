import { Box3, Matrix4, Vector3, type Mesh, type Object3D } from 'three';

/** A part starts to come off when the body behind it is hurt this badly, and hangs in full from the second value. */
const GIVES = [0.68, 0.95] as const;
/** How far the loose end of a bumper drops, metres, and what is left between it and the road. */
const DROP = 0.13;
const ROAD = 0.035;
/** How far the loose end of a wing springs up, metres. */
const LIFT = 0.09;
/** Everything in damage.ts that moves less than this from its place still counts as bodywork. */
export const LOOSEST = 0.2;

export type LoosePart = 'frontBumper' | 'rearBumper' | 'spoiler';
export const LOOSE_PARTS: readonly LoosePart[] = ['frontBumper', 'rearBumper', 'spoiler'];
const NAMED = new RegExp(`^(far_)?(decal_)?(${LOOSE_PARTS.join('|')})_`);
/** Whether a mesh of the model belongs to a part that can come loose. */
export const mayLoosen = ({ name }: Object3D): boolean => NAMED.test(name);

const share = (hit: number): number => {
  const t = Math.min(1, Math.max(0, (hit - GIVES[0]) / (GIVES[1] - GIVES[0])));
  return t * t * (3 - 2 * t);
};

/** The two values of PlayerState.hits that a part hangs on, left and right. */
export const hitsOn = (part: LoosePart, hits: readonly number[]): readonly [left: number, right: number] =>
  part === 'frontBumper' ? [hits[0] ?? 0, hits[1] ?? 0] : [hits[4] ?? 0, hits[5] ?? 0];

const PIVOT = new Vector3();
const SIZE = new Box3();
const TURN = new Matrix4();

/**
 * Where a damaged part hangs: a turn about the mount that still holds, on the side that was hit less. Writes `out` and
 * returns whether the part is loose at all. `rest` is the part in its place; `shake` -1..1 is what the wind does to it.
 */
export function hang(part: LoosePart, rest: Box3, left: number, right: number, shake: number, out: Matrix4, lowered = 0): boolean {
  const worse = Math.max(share(left), share(right));
  if (worse === 0) return false;
  // + when the right end is the loose one.
  const side = right >= left ? 1 : -1;
  const width = Math.max(0.5, rest.max.x - rest.min.x);
  const front = part === 'frontBumper';
  const wing = part === 'spoiler';
  const travel = (wing ? LIFT : -Math.min(DROP, Math.max(0, rest.min.y - lowered - ROAD))) * (0.9 + 0.1 * shake);
  // With both mounts hurt the whole part gives way, and the worse end only a little more.
  const whole = 0.7 * Math.min(share(left), share(right));
  const roll = (side * (worse - whole) * travel) / width;
  // The loose end also swings away from the body, never into it.
  const yaw = (side * worse * (front ? 1 : -1) * (0.035 + 0.008 * shake)) / width;
  PIVOT.set((-side * width) / 2, wing ? rest.min.y : rest.max.y, front ? rest.max.z : rest.min.z);
  out.makeTranslation(PIVOT.x, PIVOT.y + whole * travel, PIVOT.z).multiply(TURN.makeRotationZ(roll)).multiply(TURN.makeRotationY(yaw)).multiply(TURN.makeTranslation(-PIVOT.x, -PIVOT.y, -PIVOT.z));
  return true;
}

/** How the wind shakes a loose part, -1..1: a pure function of time, and nothing at a standstill. */
export function shakeAt(speed: number, time: number, seed: number): number {
  const wind = Math.min(1, Math.abs(speed) / 50);
  return wind * (0.6 * Math.sin(time * 37 + seed * 2.1) + 0.4 * Math.sin(time * 61 + seed));
}

/** The parts of one fitted car that can come loose. */
export class LooseParts {
  private readonly parts: { readonly part: LoosePart; readonly nodes: readonly { readonly node: Object3D; readonly rest: Matrix4 }[]; readonly box: Box3 }[] = [];
  private loose = false;
  private readonly matrix = new Matrix4();

  /** `nodes` by the names in the model, without the level of detail: `spoiler_stock`, `decal_spoiler_stock`... */
  constructor(nodes: ReadonlyMap<string, readonly Object3D[]>) {
    for (const part of LOOSE_PARTS) {
      const box = new Box3();
      const own = [...nodes].filter(([name]) => name.startsWith(`${part}_`) || name.startsWith(`decal_${part}_`)).flatMap(([, list]) => list);
      for (const node of own) {
        node.updateMatrix();
        const one = new Box3().setFromObject(node);
        if (!one.isEmpty() && Number.isFinite(one.min.x)) box.union(one);
      }
      if (!box.isEmpty()) this.parts.push({ part, box, nodes: own.map((node) => ({ node, rest: node.matrix.clone() })) });
    }
  }

  /**
   * Takes the size of each part again, from those of its nodes that are on the car. What the body kit adds is left out:
   * how far a bumper drops is the factory's, kit or not.
   */
  measure(fitted: (node: Object3D) => boolean): void {
    for (const { nodes, box } of this.parts) {
      const on = new Box3();
      for (const { node, rest } of nodes) {
        const { geometry } = node as Mesh;
        if (!fitted(node) || !geometry || node.name.endsWith('_kit')) continue;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        on.union(SIZE.copy(geometry.boundingBox!).applyMatrix4(rest));
      }
      if (!on.isEmpty()) box.copy(on);
    }
  }

  /** `lowered` is how far the body sits below its factory height. */
  update(hits: readonly number[], speed: number, time: number, lowered = 0): void {
    const hurt = hits.some((hit) => hit > GIVES[0]);
    // Intact cars are left alone, after one frame that puts everything back.
    if (!hurt && !this.loose) return;
    this.loose = hurt;
    this.parts.forEach(({ part, box, nodes }, i) => {
      const moved = hang(part, box, ...hitsOn(part, hits), shakeAt(speed, time, i), this.matrix, lowered);
      for (const { node, rest } of nodes) {
        node.matrixAutoUpdate = false;
        // So that it is not drawn together with the parts that rest.
        node.userData['loose'] = moved;
        if (moved) node.matrix.multiplyMatrices(this.matrix, rest);
        else node.matrix.copy(rest);
        node.matrixWorldNeedsUpdate = true;
      }
    });
  }
}
