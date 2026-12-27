import type { MapMarker, TrackInfo, TrackShape } from '../core/ui';

const SVG = 'http://www.w3.org/2000/svg';
const SIZE = 100;
const MARGIN = 8;
/** Places along the track worked out in advance, so that moving a marker makes no garbage. */
const PLACES = 600;

function svg(tag: string, attributes: Readonly<Record<string, string>>): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  return el;
}

/** The outline alone, as the loading screen draws it. */
export function outlineOf(path: string): SVGElement {
  const el = svg('svg', { class: 'journey', viewBox: `0 0 ${SIZE} ${SIZE}`, 'aria-hidden': 'true' });
  el.append(svg('path', { d: path }));
  return el;
}

/** Fits a track into a square and returns its outline and the points of `count` equal steps along it. */
export function layOut({ points, closed }: TrackShape, count: number): { path: string; at: (readonly [number, number])[] } {
  const all = closed ? [...points, points[0]!] : points;
  const xs = all.map((p) => p[0]);
  const zs = all.map((p) => p[1]);
  const left = Math.min(...xs);
  const top = Math.min(...zs);
  const width = Math.max(...xs) - left;
  const height = Math.max(...zs) - top;
  const scale = (SIZE - 2 * MARGIN) / Math.max(width, height, 1);
  const fit = all.map(([x, z]) => [
    SIZE / 2 + (x - left - width / 2) * scale,
    SIZE / 2 + (z - top - height / 2) * scale,
  ] as const);
  const lengths = [0];
  for (let i = 1; i < fit.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(fit[i]![0] - fit[i - 1]![0], fit[i]![1] - fit[i - 1]![1]));
  const total = lengths.at(-1)! || 1;
  const at: (readonly [number, number])[] = [];
  let i = 1;
  for (let k = 0; k < count; k++) {
    const wanted = (k / (closed ? count : count - 1)) * total;
    while (i < fit.length - 1 && lengths[i]! < wanted) i++;
    const a = fit[i - 1]!;
    const b = fit[i]!;
    const share = Math.min(1, (wanted - lengths[i - 1]!) / (lengths[i]! - lengths[i - 1]! || 1));
    at.push([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]);
  }
  const path = `M${fit.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}${closed ? 'Z' : ''}`;
  return { path, at };
}

/** A track seen from above, with the start line. Used in the HUD and on the event screen. */
export class TrackMap {
  readonly el = svg('svg', { class: 'track-map', viewBox: `0 0 ${SIZE} ${SIZE}` }) as SVGSVGElement;
  /** A dark edge, for snow and lit signs behind the line. */
  private readonly edge = svg('path', { class: 'edge' });
  private readonly road = svg('path', { class: 'road' });
  private readonly start = svg('path', { class: 'start' });
  private readonly dots = svg('g', {});
  private shown: TrackInfo | null = null;
  private places: string[] = [];
  private readonly markers: { el: SVGElement; kind: string; at: number }[] = [];

  /** `tight` crops the picture to the outline, so that it lines up with the text around it. */
  constructor(private readonly tight = false) {
    if (tight) this.el.setAttribute('preserveAspectRatio', 'xMinYMid meet');
    this.el.append(this.edge, this.road, this.start, this.dots);
  }

  show(track: TrackInfo): void {
    if (track === this.shown) return;
    this.shown = track;
    const { path, at } = layOut(track.shape, PLACES);
    this.places = at.map(([x, y]) => `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    this.edge.setAttribute('d', path);
    this.road.setAttribute('d', path);
    if (this.tight) {
      const xs = at.map((p) => p[0]);
      const ys = at.map((p) => p[1]);
      const [left, top] = [Math.min(...xs) - 1.3, Math.min(...ys) - 4];
      this.el.setAttribute('viewBox', `${left} ${top} ${Math.max(...xs) + 4 - left} ${Math.max(...ys) + 4 - top}`);
    }
    const a = at[0]!;
    const b = at[2]!;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (-(b[1] - a[1]) / long) * 5;
    const ny = ((b[0] - a[0]) / long) * 5;
    this.start.setAttribute('d', `M${a[0] - nx} ${a[1] - ny}L${a[0] + nx} ${a[1] + ny}`);
    for (const marker of this.markers) marker.at = -1;
  }

  mark(markers: readonly MapMarker[]): void {
    while (this.markers.length < markers.length) {
      const el = svg('circle', { r: '3' });
      // Below the player, who may be there already.
      this.dots.prepend(el);
      this.markers.push({ el, kind: '', at: -1 });
    }
    for (let i = 0; i < this.markers.length; i++) {
      const dot = this.markers[i]!;
      const marker = markers[i];
      const kind = marker?.kind ?? 'none';
      if (kind !== dot.kind) {
        dot.kind = kind;
        dot.el.setAttribute('class', kind);
        dot.el.setAttribute('r', kind === 'player' ? '4.6' : '3');
        // On top of everybody else.
        if (kind === 'player') this.dots.append(dot.el);
      }
      if (!marker) continue;
      const at = Math.min(PLACES - 1, Math.floor((((marker.at % 1) + 1) % 1) * PLACES));
      if (at === dot.at) continue;
      dot.at = at;
      dot.el.setAttribute('transform', this.places[at]!);
    }
  }
}
