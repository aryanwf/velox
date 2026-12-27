import { Color, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Vector2, type IUniform, type Vector3 } from 'three';
import type { Rng } from '../../core/rng';
import { LAYER } from '../../core/stages';
import type { Track } from '../../core/track';
import type { GameContext } from '../../core/types';
import { Batch } from '../shared/batch';
import { TREE_NAMES, TREES, type ConiferModels, type Tree, type TreeName } from '../shared/conifers';
import { impostorMaterials, treeMaterials } from '../shared/conifers/materials';
import { inTunnel, onRiver } from './landmarks';
import { levelled, type Junction } from './ramps';
import { VIEW, type CrossSection } from './section';
import { groundHeight, type GroundAt } from './terrain';

/** Metres from the paved edge to the nearest and the furthest tree. */
const FIRST = 9.5;
const LAST = 170;
const CELL = 5.5;
const BLOCK = 256;
/** Beyond this many metres only the trees nearest to the road are drawn. The others stand behind them. */
const FRONT_ONLY = 850;
const FRONT_ROWS = 62;
/** Metres at which a tree drops to the next model. Beyond the last it is a flat picture. */
const LEVELS = { low: [0, 14, 45], medium: [10, 28, 65], high: [14, 34, 72], ultra: [30, 80, 170] } as const;
const ROOM = [50, 200, 520] as const;
/** The models near the player are chosen again after this many metres. */
const REFILL = 6;
/** Metres ahead that show in the paint and glass of the car. */
const PROBE_REACH = 170;
/** Metres to which trees throw a shadow, and to which a model does it instead of a flat card turned to the sun. */
const SHADE_REACH = 210;
const SOLID_SHADE = 45;
/** Trees further than this from the centre line cannot reach the road with their shadow. */
const SHADE_SIDE = 95;
const SHADE_CARDS = 900;

const KINDS: readonly (readonly [TreeName, number])[] = [
  ['spruce_tall', 0.28], ['spruce_mid', 0.3], ['spruce_slim', 0.22], ['fir_wide', 0.12], ['young', 0.06], ['snag', 0.02],
];

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** `off` is the distance from the paved edge. */
export interface PlantedTree extends Tree {
  readonly off: number;
}

/** Where trees stand on the whole lap, sorted by s. `clear` keeps them off bridges; `extra` are places away from the road. */
export function plantForest(
  track: Track, c: CrossSection, junctions: readonly Junction[], rng: Rng, density: number,
  groundAt: GroundAt, clear: (s: number, side: -1 | 1, off: number) => boolean, extra: readonly { s: number; x: number; y: number }[] = [],
): PlantedTree[] {
  const trees: PlantedTree[] = [];
  const turn = (Math.PI * 2) / c.lap;
  for (let row = 0; row < Math.floor(c.lap / CELL); row++) {
    const s = row * CELL;
    const a = s * turn;
    for (const side of [-1, 1] as const) {
      // Forest, thin rows and open fields take turns. The seven draws come first, so that every quality preset has the same trees.
      const cover = 0.62 + 0.42 * Math.sin(a * 11 + side) + 0.3 * Math.sin(a * 29 + side * 2.3) + 0.18 * Math.sin(a * 67 + side * 4);
      const edge = side > 0 ? track.edge(s, 1) : c.farEdge;
      const level = side > 0 ? levelled(junctions, s) : 0;
      const room = track.room(s, side) - Math.abs(edge) - 3;
      for (let d = FIRST; d < LAST; d += CELL * (d < 50 ? 1 : 1.5)) {
        const [u, v, keep, kind, size, yaw, shade] = [rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next()] as const;
        const off = d + u * CELL;
        const at = (s + v * CELL) % c.lap;
        // Fields open up next to the road first; behind them the wood goes on.
        const thick = smooth(0.12, 0.85, cover + smooth(40, 150, off) * 0.45);
        const chance = thick * (off < 16 ? 0.5 : 0.78);
        if (keep > chance || off > room || (off > 45 && keep > density * chance)) continue;
        if ((level > 0 && off < 108) || onRiver(at, 12) || !clear(at, side, off)) continue;
        // On the hill over the tunnel they begin beyond the mouth, and stand closer.
        if (inTunnel(at, 40) && off < 15) continue;
        let left = kind;
        let type = KINDS[0]![0];
        for (const [name, share] of KINDS) {
          type = name;
          if ((left -= share) <= 0) break;
        }
        if (off < 18 && shade < 0.25) type = 'young';
        const tone = 0.8 + 0.3 * shade;
        trees.push({
          off, type, s: at, x: edge + side * off, y: groundHeight(groundAt, at, side, off) - 0.25, yaw: yaw * Math.PI * 2,
          scale: 0.75 + 0.5 * size * size + 0.12 * smooth(20, 60, off), tint: new Color(tone * (0.96 + 0.08 * u), tone, tone * (0.98 + 0.06 * v)),
        });
      }
    }
  }
  for (const place of extra) {
    const [kind, size, yaw, shade] = [rng.next(), rng.next(), rng.next(), rng.next()] as const;
    const tone = 0.8 + 0.3 * shade;
    // Counted as near the road, so that they are drawn from any distance: nothing stands in front of them.
    trees.push({ ...place, off: 0, type: KINDS[Math.floor(kind * 4)]![0], yaw: yaw * Math.PI * 2, scale: 0.9 + 0.5 * size, tint: new Color(tone, tone, tone) });
  }
  return trees.sort((p, q) => p.s - q.s);
}

interface Block {
  readonly mesh: InstancedMesh;
  readonly start: number;
  /** How many of its pictures, which come first, stand near the road. */
  readonly front: number;
}

/**
 * The forest of the lap. Flat pictures of all trees are sent to the GPU once, in blocks, and seen as far as the map goes.
 * Around the player they make room for models, which are few enough to be chosen again every few metres.
 */
export class Forest {
  private readonly blocks: Block[] = [];
  private readonly starts: number[] = [];
  private readonly near: Batch[][];
  private readonly shade: Batch[] = [];
  private readonly shadeCards: { readonly batch: Batch; readonly kinds: InstancedBufferAttribute } | null = null;
  private readonly levels: readonly [number, number, number];
  /** Render z and radius within which models stand in for the pictures. */
  private readonly clearing: IUniform<Vector2>;
  private filledAt = Number.NaN;
  private filledOrigin = Number.NaN;
  private sent = false;

  constructor(
    private readonly ctx: GameContext,
    private readonly lap: number,
    private readonly trees: readonly PlantedTree[],
    models: ConiferModels,
    /** Towards the sun, on a map with shadows. */
    sun: IUniform<Vector3> | null,
  ) {
    const glow = { value: new Color(1, 0.8, 0.62) };
    this.levels = LEVELS[ctx.quality.name];
    this.clearing = { value: new Vector2(0, this.levels[2]) };
    const { material, depth } = treeMaterials(ctx, glow, models);
    const flat = impostorMaterials(ctx, glow, models, null, this.clearing).material;
    const geometry = (name: TreeName, lod: number) => {
      const { lods } = TREES[name];
      return models.nodes.get(lods[Math.min(lod, lods.length - 1)]!.node)!;
    };
    this.near = TREE_NAMES.map((name) => ROOM.map((room, lod) => new Batch(ctx, geometry(name, lod), material, room, LAYER.DETAIL_NO_REFLECT)));
    if (sun) {
      this.shade = TREE_NAMES.map((name) => new Batch(ctx, geometry(name, 2), material, 60, LAYER.SHADOW_ONLY, depth));
      const cards = impostorMaterials(ctx, glow, models, sun);
      const batch = new Batch(ctx, new PlaneGeometry(1, 1), cards.material, SHADE_CARDS, LAYER.SHADOW_ONLY, cards.depth ?? undefined);
      const kinds = new InstancedBufferAttribute(new Float32Array(SHADE_CARDS * 2), 2);
      batch.mesh.geometry.setAttribute('kind', kinds);
      this.shadeCards = { batch, kinds };
    }

    const matrix = new Matrix4();
    let from = 0;
    for (let start = 0; start < lap; start += BLOCK) {
      this.starts.push(from);
      let to = from;
      while (to < trees.length && trees[to]!.s < start + BLOCK) to++;
      const count = to - from;
      if (count > 0) {
        const card = new PlaneGeometry(1, 1);
        const kinds = new Float32Array(count * 2);
        const mesh = new InstancedMesh(card, flat, count);
        const inFront = (tree: PlantedTree) => tree.off < FRONT_ROWS;
        const own = trees.slice(from, to);
        const pictures = [...own.filter(inFront), ...own.filter((tree) => !inFront(tree))];
        const front = own.filter(inFront).length;
        for (let i = 0; i < count; i++) {
          const tree = pictures[i]!;
          matrix.makeScale(tree.scale, tree.scale, tree.scale).setPosition(tree.x, tree.y, start - tree.s);
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, tree.tint);
          kinds[i * 2] = TREE_NAMES.indexOf(tree.type);
          kinds[i * 2 + 1] = tree.yaw;
        }
        card.setAttribute('kind', new InstancedBufferAttribute(kinds, 2));
        mesh.name = 'highway-forest';
        mesh.frustumCulled = false;
        // Pictures take shadows and throw none; render leaves meshes alone that have chosen.
        mesh.receiveShadow = true;
        mesh.layers.set(LAYER.DETAIL);
        ctx.scene.add(mesh);
        this.blocks.push({ mesh, start, front });
      }
      from = to;
    }
  }

  update(playerS: number): void {
    const { ctx, lap } = this;
    const from = playerS - 24;
    const lapStart = Math.floor(from / lap) * lap;
    const first = !this.sent;
    this.sent = true;
    for (const { mesh, start, front } of this.blocks) {
      const s = start + BLOCK < from - lapStart ? lapStart + start + lap : lapStart + start;
      const inView = s <= from + VIEW.ahead;
      mesh.visible = inView || first;
      // In the first frame every block goes to the GPU, those out of sight without being drawn.
      mesh.count = !inView ? 0 : s > playerS + FRONT_ONLY ? front : mesh.instanceMatrix.count;
      mesh.position.z = ctx.space.toZ(s);
      // The reflections on the car see 160 m. Further blocks stay out of them, as they are drawn once more for each.
      mesh.layers.set(s < playerS + PROBE_REACH ? LAYER.DETAIL : LAYER.DETAIL_NO_REFLECT);
    }
    const at = Math.floor(playerS / REFILL) * REFILL;
    if (at === this.filledAt && ctx.space.originS === this.filledOrigin) return;
    this.filledAt = at;
    this.filledOrigin = ctx.space.originS;
    this.choose(at);
  }

  /** Picks the models for the trees around this place. */
  private choose(centre: number): void {
    const { ctx, lap, trees, levels, near, shade, shadeCards } = this;
    this.clearing.value.x = ctx.space.toZ(centre);
    const all = [...near.flat(), ...shade, ...(shadeCards ? [shadeCards.batch] : [])];
    for (const batch of all) batch.begin();
    const reach = shade.length > 0 ? Math.max(SHADE_REACH, levels[2]) : levels[2];
    const local = ((centre % lap) + lap) % lap;
    // One more before the start of the lap, because the last block may be a short one.
    for (let block = Math.floor((local - reach) / BLOCK) - (local < reach ? 1 : 0); block <= Math.floor((local + reach) / BLOCK); block++) {
      const n = this.starts.length;
      const index = ((block % n) + n) % n;
      const turn = block < 0 ? -lap : block >= n ? lap : 0;
      const end = index + 1 < n ? this.starts[index + 1]! : trees.length;
      for (let i = this.starts[index]!; i < end; i++) {
        const tree = trees[i]!;
        const ahead = tree.s + turn - local;
        const far = Math.hypot(ahead, tree.x);
        if (far > reach) continue;
        const kind = TREE_NAMES.indexOf(tree.type);
        const z = ctx.space.toZ(centre + ahead);
        if (far < levels[2] && ahead > -26) near[kind]![far < levels[0] ? 0 : far < levels[1] ? 1 : 2]!.add(tree, z);
        if (!shadeCards || far > SHADE_REACH || Math.abs(tree.x) > SHADE_SIDE) continue;
        if (far < SOLID_SHADE) shade[kind]!.add(tree, z);
        else {
          const i = shadeCards.batch.add(tree, z, false);
          if (i >= 0) shadeCards.kinds.setXY(i, kind, tree.yaw);
        }
      }
    }
    if (shadeCards) shadeCards.kinds.needsUpdate = true;
    for (const batch of all) batch.commit();
  }
}
