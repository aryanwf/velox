import type { Track } from '../../core/track';

/** Metres drawn ahead of the player and kept behind them. */
export const VIEW = { ahead: 1840, behind: 96 } as const;

const LAMP_SPACING = 50;
const DASH_PITCH = 18;

/** Heads of the street lamps: twin arms on the median, single arms on the verge, staggered. */
export const LAMP = { height: 12, medianArm: 2.9, vergePole: 2.4, vergeArm: 3.6 } as const;

/** White lines, metres, after the German motorway standard. */
export const LINE = { dash: 6, lane: 0.15, edge: 0.3 } as const;

export const BARRIER = { width: 0.62, height: 0.95 } as const;

/** Everything across the road that stays the same along the route. Offsets are from the centre line, + is right. */
export interface CrossSection {
  readonly lap: number;
  readonly laneWidth: number;
  /** Outer edge of the innermost lane, where the solid line next to the median runs. */
  readonly inner: number;
  readonly innerShoulder: number;
  /** Paved edge next to the median. */
  readonly medianRight: number;
  readonly medianLeft: number;
  readonly median: number;
  /** The other carriageway: its lanes run from farInner to the left. */
  readonly farInner: number;
  readonly farLanes: number;
  readonly farEdge: number;
  /** Furthest the paved road reaches on the right, with every lane open. */
  readonly rightMost: number;
  readonly outerShoulder: number;
  /** Lamps and dashes are stretched a little so that a whole number fits the lap. */
  readonly lampSpacing: number;
  readonly dashPitch: number;
  readonly vergeLamp: number;
  readonly farLamp: number;
}

export function crossSection(track: Track): CrossSection {
  const lanes = track.lanes(0);
  const far = track.oncomingLanes();
  if (!track.closed || lanes.length < 2 || far.length < 2) throw new Error(`${track.id}: a highway is a closed route with two carriageways`);
  const laneWidth = lanes[1]! - lanes[0]!;
  const inner = lanes[0]! - laneWidth / 2;
  const medianRight = track.edge(0, -1);
  const innerShoulder = inner - medianRight;
  const outerShoulder = track.edge(0, 1) - (lanes[lanes.length - 1]! + laneWidth / 2);
  const farInner = far[0]! + laneWidth / 2;
  const medianLeft = farInner + innerShoulder;
  const farEdge = far[far.length - 1]! - laneWidth / 2 - outerShoulder;
  const rightMost = track.halfWidth(0);
  return {
    lap: track.length,
    laneWidth,
    inner,
    innerShoulder,
    medianRight,
    medianLeft,
    median: (medianRight + medianLeft) / 2,
    farInner,
    farLanes: far.length,
    farEdge,
    rightMost,
    outerShoulder,
    lampSpacing: track.length / Math.round(track.length / LAMP_SPACING),
    dashPitch: track.length / Math.round(track.length / DASH_PITCH),
    vergeLamp: rightMost + LAMP.vergePole - LAMP.vergeArm,
    farLamp: farEdge - LAMP.vergePole + LAMP.vergeArm,
  };
}
