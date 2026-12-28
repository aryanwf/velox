import { BoxGeometry, BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { TUNNEL_SPAN } from '../../core/motorway';
import type { Rng } from '../../core/rng';
import type { Track } from '../../core/track';
import { f } from './num';
import { sheet } from './ramps';
import type { CrossSection } from './section';
import { groundHeight, type GroundAt } from './terrain';

/** Both lie on straights of the motorway, within the ten kilometres of the sprint. */
export const RIVER = { from: 5010, to: 5610, depth: 34, half: 95 } as const;
export const TUNNEL = { ...TUNNEL_SPAN, height: 6.8, wall: 1.25 } as const;
/** Pavement outside the road on the bridge, metres. */
const LEDGE = 4.6;
const RIVER_MIDDLE = (RIVER.from + RIVER.to) / 2;
/** Towers of the bridge, their height above the road, and how far their cables reach along it. */
export const TOWERS = { at: [RIVER.from + 165, RIVER.to - 165], height: 66, reach: 160 } as const;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export const onRiver = (s: number, room = 0) => s > RIVER.from - room && s < RIVER.to + room;
export const inTunnel = (s: number, room = 0) => s > TUNNEL.from - room && s < TUNNEL.to + room;

/** 0..1: how far the valley has opened here. */
const valley = (s: number) => smooth(RIVER.from, RIVER.from + 95, s) * (1 - smooth(RIVER.to - 95, RIVER.to, s));

/** Height of the valley floor above the road at s. The river is level, although the road is not. */
function floor(track: Track, s: number): number {
  return track.sample(RIVER_MIDDLE).height - RIVER.depth - track.sample(s).height;
}

/** Whether there is ice at this distance along the road, for a river that winds a little to either side. */
const iceAt = (s: number, x: number) => 1 - smooth(RIVER.half - 16, RIVER.half, Math.abs(s - RIVER_MIDDLE - 60 * Math.sin(x / 260)));

/** Bends the ground beside the road into the river valley and the hill over the tunnel. */
export function shapeGround(track: Track, s: number, side: -1 | 1, off: number, base: number): { y: number; ice: number } {
  if (onRiver(s)) {
    // A ledge at the height of the road, then straight down to the valley.
    if (off <= LEDGE) return { y: -0.03, ice: 0 };
    const deep = valley(s);
    const bank = 5 * Math.sin(s * 0.05 + off * 0.03 + side) * (1 - iceAt(s, side * off));
    return { y: base * (1 - deep) + (floor(track, s) + bank * 0.5) * deep, ice: deep > 0.98 ? iceAt(s, side * off) : 0 };
  }
  const near = smooth(TUNNEL.from - 75, TUNNEL.from + 6, s) * (1 - smooth(TUNNEL.to - 6, TUNNEL.to + 75, s));
  if (near > 0) {
    const hill = 12 + 12 * smooth(12, 80, off) + 4 * smooth(TUNNEL.from, TUNNEL.from + 120, s) * (1 - smooth(TUNNEL.to - 120, TUNNEL.to, s));
    return { y: base * (1 - near) + near * hill * smooth(3, 13, off), ice: 0 };
  }
  return { y: base, ice: 0 };
}

/** The hill where it crosses the road, from one side of the cutting to the other. */
export function tunnelLid(track: Track, c: CrossSection): BufferGeometry {
  const rows = [];
  for (let s: number = TUNNEL.from; s <= TUNNEL.to; s += 8) {
    const crown = 4 * smooth(TUNNEL.from, TUNNEL.from + 120, s) * (1 - smooth(TUNNEL.to - 120, TUNNEL.to, s));
    const [left, right] = [c.farEdge - 17, track.edge(s, 1) + 17];
    rows.push({
      s,
      line: [0, 0.12, 0.35, 0.5, 0.65, 0.88, 1].map((t) => ({
        x: left + (right - left) * t, y: 11 + crown + (t > 0 && t < 1 ? 1.6 + 0.7 * Math.sin(s * 0.06 + t * 9) : 0), a: 20,
      })),
    });
  }
  return sheet(rows, 0);
}

/** Walls and ceiling of one tube, seen from inside. */
export function tunnelTube(left: number, right: number): BufferGeometry {
  const rows = [];
  const h = TUNNEL.height;
  for (let s: number = TUNNEL.from; s <= TUNNEL.to; s += 8) {
    rows.push({ s, line: [[left, -0.1], [left, h - 1.4], [left + 1.3, h], [right - 1.3, h], [right, h - 1.4], [right, -0.1]].map(([x, y]) => ({ x: x!, y: y!, a: 0 })) });
  }
  return sheet(rows, 0);
}

export const tubes = (track: Track, c: CrossSection) => [
  { left: c.medianRight - 0.78, right: track.edge(TUNNEL.from + 40, 1) + TUNNEL.wall },
  { left: c.farEdge - TUNNEL.wall, right: c.medianLeft + 0.78 },
] as const;

/** Tiles, soot, lamps and escape signs inside. Glow is set apart, since the lamps burn by day as well. */
export const TUBE_SURFACE = /* glsl */ `
float tubeS = hwLap(vNsrStraight.z) - ${f(TUNNEL.from)};
float tubeY = vNsrStraight.y;
float tubeW = max(max(abs(dFdx(vNsrStraight.z)), abs(dFdy(vNsrStraight.z))), 0.004);
float tubeH = max(max(abs(dFdx(tubeY)), abs(dFdy(tubeY))), 0.004);
float tiled = 1.0 - smoothstep(3.45 - tubeH, 3.45 + tubeH, tubeY);
float tubeSoot = hwFbm(vec2(tubeS * 0.11, tubeY * 0.6));
float tubeJoint = max(hwStripe(tubeS, 1.6, 0.03, tubeW), hwStripe(tubeY, 0.86, 0.03, tubeH));
vec3 tubeColor = mix(vec3(0.2, 0.19, 0.175) * mix(0.55, 1.1, tubeSoot), vec3(0.6, 0.62, 0.6) * mix(0.7, 1.08, tubeSoot) * (1.0 - 0.5 * tubeJoint), tiled);
tubeColor *= mix(0.35, 1.0, smoothstep(0.0, 1.1, tubeY));
// A yellow band at eye level, and a kerb.
tubeColor = mix(tubeColor, vec3(0.62, 0.36, 0.03), hwBand(tubeY - 1.15, 0.09, tubeH));
tubeColor = mix(tubeColor, vec3(0.1), hwStripe(tubeS, 12.0, 0.18, tubeW) * (1.0 - tiled));
diffuseColor.rgb = tubeColor;
// Lamps under the slanted corners, and green signs that show the way out.
float tubeLamp = hwStripe(tubeS, 6.0, 2.6, tubeW) * hwBand(tubeY - ${f(TUNNEL.height - 0.75)}, 0.13, tubeH);
float tubeExit = hwStripe(tubeS + 30.0, 80.0, 1.3, tubeW) * hwBand(tubeY - 2.75, 0.3, tubeH);
`;
export const TUBE_GLOW = 'totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * tubeLamp * 7.0 + vec3(0.03, 0.9, 0.35) * tubeExit * 1.3;';

/** Concrete face of the tunnel with its two mouths: boxes as width, height, depth, x, y, z. */
export function portalBoxes(track: Track, c: CrossSection): readonly (readonly [number, number, number, number, number, number])[] {
  const [ours, theirs] = tubes(track, c);
  const top = 12.6;
  const h = TUNNEL.height;
  const [left, right] = [theirs.left - 16, ours.right + 16];
  const middle = (left + right) / 2;
  return [
    [right - left, top - h, 1.6, middle, (top + h) / 2, 0],
    [16, h + 2, 1.6, right - 8, h / 2 - 1, 0],
    [16, h + 2, 1.6, left + 8, h / 2 - 1, 0],
    [ours.left - theirs.right, h + 1, 1.6, (ours.left + theirs.right) / 2, h / 2 - 0.5, 0],
    [right - left + 1, 0.6, 2.4, middle, top + 0.2, 0.3],
  ];
}

/** Beam from one point to another, as (x, y, distance along the road). */
function rod(from: Vector3, to: Vector3, size: number): BufferGeometry {
  const along = to.clone().sub(from);
  const beam = new BoxGeometry(size, size, along.length());
  const facing = new Vector3(0, 1, 0).cross(along).normalize();
  const up = along.clone().cross(facing).normalize();
  const position = beam.getAttribute('position') as BufferAttribute;
  const axis = along.clone().normalize();
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    p.copy(from).add(to).multiplyScalar(0.5).addScaledVector(facing, x).addScaledVector(up, y).addScaledVector(axis, z);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  beam.computeVertexNormals();
  return beam;
}

/**
 * One tower with its cables: a portal over both carriageways. Every vertex follows the road at its own place, so cables
 * meet the deck although it slopes. z is measured from the tower.
 */
export function bridgeTower(track: Track, c: CrossSection): { readonly tower: BufferGeometry[]; readonly cables: BufferGeometry[] } {
  const sides = [c.farEdge - 3.9, track.edge(RIVER_MIDDLE, 1) + 3.9] as const;
  const middle = (sides[0] + sides[1]) / 2;
  const { height, reach } = TOWERS;
  const tower: BufferGeometry[] = [];
  for (const x of sides) {
    // The legs lean in above the traffic.
    const top = x + (middle - x) * 0.34;
    tower.push(rod(new Vector3(x, -RIVER.depth - 4, 0), new Vector3(x, 9, 0), 2.6), rod(new Vector3(x, 8.5, 0), new Vector3(top, height, 0), 2.3));
  }
  const inner = (y: number) => (1 - (0.34 * (y - 9)) / (height - 9)) * ((sides[1] - sides[0]) / 2);
  for (const [y, size] of [[9.6, 1.7], [38, 1.3], [height - 3, 2]] as const) {
    tower.push(rod(new Vector3(middle - inner(y), y, 0), new Vector3(middle + inner(y), y, 0), size));
  }
  const cables: BufferGeometry[] = [];
  const count = 11;
  for (const x of sides) {
    for (const way of [-1, 1]) {
      for (let i = 1; i <= count; i++) {
        const y = 24 + (height - 28) * (i / count);
        const lean = 0.34 * ((y - 9) / (height - 9));
        cables.push(rod(new Vector3(x, 0.2, (way * reach * i) / count), new Vector3(x + (middle - x) * lean, y, 0), 0.2));
      }
    }
  }
  return { tower, cables };
}

/** The valley beyond the ground that follows the road, on one side: ice between two banks, out to a kilometre. */
export function valleyGeometry(track: Track, c: CrossSection, side: -1 | 1, groundAt: GroundAt): BufferGeometry {
  // It begins under the last strip of the ground beside the road, which ends 200 m from the centre line at most.
  const start = 176;
  const edge = side > 0 ? track.edge(RIVER_MIDDLE, 1) : -c.farEdge;
  const level = track.sample(RIVER_MIDDLE).height;
  const rows = [];
  for (let along = -620; along <= 620; along += 20) {
    const line = [];
    for (let i = 0; i <= 18; i++) {
      const x = side * (start + (i / 18) ** 1.4 * 860);
      const s = RIVER_MIDDLE + along;
      const beside = groundHeight(groundAt, s, side, start - edge) + track.sample(s).height - level - 0.9;
      const { y, ice } = valleyAt(s, x, beside);
      line.push({ x, y, a: 60, b: ice });
    }
    rows.push({ s: RIVER_MIDDLE + along, line: side > 0 ? line : line.reverse() });
  }
  return sheet(rows, 0);
}

/** Height above the road in the middle of the bridge. `beside` is that of the ground next to the road, which it continues. */
function valleyAt(s: number, x: number, beside = 0): { y: number; ice: number } {
  const ice = iceAt(s, x);
  const away = Math.abs(s - RIVER_MIDDLE - 60 * Math.sin(x / 260));
  const rise = smooth(RIVER.half, 420, away);
  const wide = -RIVER.depth + (1 - ice) * 1.5 + rise * (RIVER.depth + 16 + 9 * Math.sin(x * 0.011 + s * 0.006));
  return { y: beside + (wide - beside) * smooth(200, 330, Math.abs(x)), ice };
}

/** Trees on the far banks, as offsets for the forest. y is above the road at s. */
export function valleyTrees(track: Track, rng: Rng, count: number): { s: number; x: number; y: number }[] {
  const level = track.sample(RIVER_MIDDLE).height;
  const out: { s: number; x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) {
    // Only as far as the road is straight: trees follow its bends, the valley does not.
    const s = RIVER_MIDDLE + rng.range(-300, 300);
    const x = (rng.chance(0.5) ? 1 : -1) * rng.range(330, 960);
    const { y, ice } = valleyAt(s, x);
    if (ice === 0) out.push({ s, x, y: y - 0.6 + level - track.sample(s).height });
  }
  return out;
}

export const valleyPlace = RIVER_MIDDLE;

/** Light inside the tunnel, and how much daylight still gets in. For p on the straight road at distance s. */
export const TUNNEL_LIGHT = /* glsl */ `
/** 0 outside, 1 well inside. Daylight reaches a little way in. */
float hwInside(vec3 p, float s) {
  if (p.y > ${f(TUNNEL.height + 0.15)}) return 0.0;
  return smoothstep(${f(TUNNEL.from - 1)}, ${f(TUNNEL.from + 26)}, s) * smoothstep(${f(TUNNEL.to + 1)}, ${f(TUNNEL.to - 26)}, s);
}
vec3 hwTunnelLamps(float s, vec3 n) {
  float wave = 0.82 + 0.18 * cos((s - ${f(TUNNEL.from + 1.3)}) * ${f((Math.PI * 2) / 6)});
  return vec3(1.0, 0.86, 0.64) * 2.6 * wave * (0.55 + 0.45 * max(n.y, 0.0));
}
`;
