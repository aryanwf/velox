import { BoxGeometry, BufferAttribute, Color, CylinderGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fenceAt, shoulderSites, WARNING, WORKS } from '../../core/motorway';
import type { Track } from '../../core/track';
import type { ParkedVehicle } from '../../core/types';
import { TRAFFIC_SPECS } from '../../core/vehicleSpecs';
import type { Prop } from './lapProps';

/** What stands on the shoulder: broken-down vehicles and works. Where it all is comes from core; here is how it looks. */

/** Metres between two cones, and metres behind the player and ahead to which the vehicles are on the road. */
const SPACING = 3;
const BEHIND = 100;
const AHEAD = 1200;
/** Vehicles are lowered by this share of their clearance here, and lifted by as much where they are drawn. */
const SAG = 0.7;

const AMBER = new Color(1, 0.5, 0.04);

function paint(geometry: BufferGeometry, hex: number): BufferGeometry {
  const color = new Color(hex);
  const count = geometry.getAttribute('position').count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) color.toArray(data, i * 3);
  geometry.setAttribute('color', new BufferAttribute(data, 3));
  return geometry;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) =>
  paint(new BoxGeometry(w, h, d).translate(x, y, z), hex);

const ORANGE = 0xf05000;
const WHITE = 0xe8ecef;
const DARK = 0x14171a;

/** A cone, and the red and white board that leads from it to the next one. */
export function coneGeometry(): BufferGeometry {
  const parts = [
    box(0.42, 0.06, 0.42, 0, 0.03, 0, DARK),
    paint(new CylinderGeometry(0.035, 0.16, 0.8, 8).translate(0, 0.46, 0), ORANGE),
    paint(new CylinderGeometry(0.083, 0.108, 0.16, 8).translate(0, 0.54, 0), WHITE),
  ];
  for (let i = 0; i < 4; i++) parts.push(box(0.06, 0.2, SPACING / 4, 0, 0.72, -(i + 0.5) * (SPACING / 4), i % 2 ? WHITE : 0xc01408));
  return mergeGeometries(parts)!;
}

/** A board on two posts at the back of a works zone, for the lamps of its arrow. */
export function arrowBoard(): BufferGeometry {
  return mergeGeometries([
    box(2, 1.1, 0.1, 0, 2.1, 0, DARK),
    box(2.1, 0.09, 0.12, 0, 2.7, 0, ORANGE),
    box(2.1, 0.09, 0.12, 0, 1.5, 0, ORANGE),
    box(0.1, 1.6, 0.1, -0.7, 0.8, 0, 0x5d6468),
    box(0.1, 1.6, 0.1, 0.7, 0.8, 0, 0x5d6468),
  ])!;
}

/** The plate that stands ahead of a works zone, beside the road: a diamond with a mark that says look out. */
export function warningPlate(): BufferGeometry {
  const diamond = (size: number, depth: number, z: number, hex: number) => paint(new BoxGeometry(size, size, depth).rotateZ(Math.PI / 4).translate(0, 2.2, z), hex);
  return mergeGeometries([
    diamond(1.35, 0.06, 0, DARK),
    diamond(1.18, 0.02, 0.04, 0xffa000),
    box(0.17, 0.62, 0.02, 0, 2.35, 0.06, DARK),
    box(0.17, 0.17, 0.02, 0, 1.8, 0.06, DARK),
    box(0.11, 2, 0.11, 0, 0.6, -0.05, 0x5d6468),
  ])!;
}

export interface ShoulderProps {
  readonly cones: Prop[];
  readonly boards: Prop[];
  readonly plates: Prop[];
  /** Amber lamps that flash, with the hazard lights of the vehicles. */
  readonly lamps: Prop[];
}

export function shoulderProps(track: Track): ShoulderProps {
  const cones: Prop[] = [];
  const boards: Prop[] = [];
  const plates: Prop[] = [];
  const lamps: Prop[] = [];
  const lamp = (s: number, x: number, y: number, scale = 0.6) => lamps.push({ s, x, y, scale, color: AMBER });
  for (const site of shoulderSites(track)) {
    const { s, x, type } = site.vehicle;
    const spec = TRAFFIC_SPECS[type]!;
    const back = s - spec.length / 2 - 0.12;
    const low = spec.mass > 5000 ? 1.15 : 0.82;
    for (const side of [-1, 1]) lamp(back, x + side * (spec.width / 2 - 0.2), low);
    if (site.kind === 'breakdown') continue;
    lamp(s - 1, x, spec.height + 0.15, 0.8);
    // Cones every few metres along the fence, each turned towards the next.
    for (let i = 1; i < site.fence.length; i++) {
      const [from, left] = site.fence[i - 1]!;
      const [to, right] = site.fence[i]!;
      const along = to - from;
      const long = Math.hypot(along, right - left);
      const count = Math.round(long / SPACING);
      for (let k = 0; k < count; k++) {
        const at = from + (along * k) / count;
        cones.push({ s: at, x: fenceAt(site, at), yaw: Math.atan2(left - right, along), scale: [1, 1, long / count / SPACING] });
      }
    }
    const [end, edge] = site.fence[site.fence.length - 1]!;
    cones.push({ s: end, x: edge, scale: [1, 1, 0.01] });
    // An arrow towards the lanes.
    const at = site.from + WORKS.taper - 4;
    const middle = x + 0.05;
    boards.push({ s: at, x: middle });
    for (const [dx, dy] of [[-0.75, 0], [-0.5, 0.22], [-0.5, -0.22], [-0.25, 0.42], [-0.25, -0.42], [-0.4, 0], [-0.05, 0], [0.3, 0], [0.65, 0]] as const) {
      lamp(at - 0.1, middle + dx, 2.1 + dy, 0.32);
    }
    const before = site.from - WARNING;
    const beside = track.edge(before, 1) + 1.7;
    plates.push({ s: before, x: beside });
    lamp(before - 0.1, beside, 3.3, 0.7);
  }
  return { cones, boards, plates, lamps };
}

/**
 * Keeps the vehicles on the shoulder around the player at the head of the list of parked ones. `show` rewrites the list
 * only when one comes into view or leaves it, or when `others` changes, and says whether it did.
 */
export function standingVehicles(track: Track, list: ParkedVehicle[]): (player: number, others: readonly ParkedVehicle[], changed: boolean) => void {
  const sites = shoulderSites(track);
  const { length } = track;
  const of = (i: number) => sites[i % sites.length]!;
  const lapOf = (i: number) => Math.floor(i / sites.length) * length;
  let first = -1;
  let count = -1;
  return (player, others, changed) => {
    if (sites.length === 0) return;
    let from = 0;
    let found = 0;
    for (let i = Math.max(0, Math.floor((player - BEHIND) / length) * sites.length); ; i++) {
      const s = of(i).vehicle.s + lapOf(i);
      if (s < player - BEHIND) continue;
      if (s > player + AHEAD) break;
      if (found++ === 0) from = i;
    }
    if (!changed && from === first && found === count) return;
    first = from;
    count = found;
    list.length = 0;
    for (let i = from; i < from + found; i++) {
      const { s, x, yaw, type, variant } = of(i).vehicle;
      list.push({ s: s + lapOf(i), x, y: -SAG * TRAFFIC_SPECS[type]!.hoverHeight, yaw, type, variant, hazard: true });
    }
    list.push(...others);
  };
}
