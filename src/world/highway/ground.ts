import type { Material } from 'three';
import { LAYER } from '../../core/stages';
import type { Track } from '../../core/track';
import type { GameContext } from '../../core/types';
import type { HighwayUniforms } from './glsl';
import { LapStrip, type StripPlan } from './lapStrip';
import { roadExtension, type RoadTextures } from './road';
import { levelled, type Junction } from './ramps';
import { BARRIER, VIEW, type CrossSection } from './section';
import { shapeGround } from './landmarks';
import { vergeHeight, VERGE_OFFSETS, type GroundAt } from './terrain';
import { barrierExtension, vergeExtension } from './verge';

const STEP = 8;

/** Half outline of a concrete step barrier: distance from its middle, height. */
const OUTLINE: readonly (readonly [number, number])[] = [
  [BARRIER.width / 2, 0], [BARRIER.width / 2 - 0.02, 0.1], [0.17, 0.32], [0.1, BARRIER.height - 0.03], [0.07, BARRIER.height],
];

/** The one source for the height of the ground: for its own surface and for everything that stands on it. */
export const createGroundAt = (track: Track, c: CrossSection, list: readonly Junction[]): GroundAt => (s, side, off) =>
  shapeGround(track, s, side, off, vergeHeight(c.lap, s, side, off, side > 0 ? levelled(list, s) : 0));

export interface Ground {
  readonly strips: readonly LapStrip[];
  /** For ramps, which look the same. */
  readonly road: Material;
  readonly verge: Material;
  /** Snow that is moved as a whole instead of following the road. */
  readonly land: Material;
}

/** Both carriageways, the median with its barriers, and the snow on either side. */
export function createGround(ctx: GameContext, track: Track, c: CrossSection, uniforms: HighwayUniforms, textures: RoadTextures, groundAt: GroundAt): Ground {
  const { surfaces, scene } = ctx;
  const road = surfaces.standard({ roughness: 1 }, 'none', roadExtension(c, uniforms, textures));
  const verge = surfaces.standard({ roughness: 1 }, 'none', vergeExtension(c, uniforms));
  const land = surfaces.standard({ roughness: 1 }, 'none', vergeExtension(c, uniforms), 'rigid');
  const barrier = surfaces.standard({ roughness: 1 }, 'none', barrierExtension(c, uniforms));
  const strip = (plan: StripPlan, material: typeof road, layer: number) => new LapStrip(scene, c.lap, VIEW, plan, material, layer);

  const ours: StripPlan = {
    step: STEP,
    columns: 4,
    point(s, column, out) {
      const right = track.edge(s, 1);
      out.x = c.medianRight + ((right - c.medianRight) * column) / 3;
      out.y = 0;
      out.a = out.x - c.inner;
      out.b = (right - c.outerShoulder - c.inner) / c.laneWidth;
    },
  };
  const theirs: StripPlan = {
    step: STEP,
    columns: 4,
    point(_, column, out) {
      out.x = c.farEdge + ((c.medianLeft - c.farEdge) * column) / 3;
      out.y = 0;
      out.a = c.farInner - out.x;
      out.b = c.farLanes;
    },
  };
  const side = (sign: -1 | 1): StripPlan => ({
    step: STEP,
    columns: VERGE_OFFSETS.length,
    point(s, column, out) {
      const edge = sign > 0 ? track.edge(s, 1) : c.farEdge;
      const off = VERGE_OFFSETS[sign > 0 ? column : VERGE_OFFSETS.length - 1 - column]!;
      const room = Math.max(12, track.room(s, sign) - Math.abs(edge));
      out.a = Math.min(off, room);
      out.x = edge + sign * out.a;
      const { y, ice } = groundAt(s, sign, out.a);
      out.y = y;
      out.b = ice;
    },
  });
  // Up one side of the outline and down the other, for the barriers at both edges of the median.
  const outline = [...OUTLINE.map(([x, y]) => [-x, y] as const), ...[...OUTLINE].reverse()];
  const wall = (middle: number, facing: number): StripPlan => ({
    step: STEP,
    columns: outline.length,
    hard: true,
    point(_, column, out) {
      const [x, y] = outline[column]!;
      out.x = middle + x;
      out.y = y;
      out.a = x;
      out.b = facing;
    },
  });
  const rightWall = c.medianRight - BARRIER.width / 2;
  const leftWall = c.medianLeft + BARRIER.width / 2;
  const infill: StripPlan = {
    step: STEP,
    columns: 5,
    point(s, column, out) {
      out.x = leftWall + ((rightWall - leftWall) * column) / 4;
      out.y = 0.42 + 0.2 * Math.sin((column / 4) * Math.PI) + 0.07 * Math.sin((s * 2 * Math.PI * 160) / c.lap + column);
      out.a = 6;
      out.b = 0;
    },
  };

  const strips = [
    strip(ours, road, LAYER.GROUND),
    strip(theirs, road, LAYER.GROUND),
    strip(side(1), verge, LAYER.GROUND),
    strip(side(-1), verge, LAYER.GROUND),
    strip(infill, verge, LAYER.GROUND),
    strip(wall(rightWall, 1), barrier, LAYER.DETAIL_NO_REFLECT),
    strip(wall(leftWall, 0), barrier, LAYER.DETAIL_NO_REFLECT),
  ];
  return { strips, road, verge, land };
}
