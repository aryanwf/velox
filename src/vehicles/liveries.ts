import { STYLE, type Style } from './trafficParts';

/*
 * Firms that do not exist, and their names on the sides of lorries, box trucks, delivery vans and city buses. The
 * pictures are drawn at load into the lower part of the number plates' texture; the vehicle shader lays one on the flat
 * sides of a body and no file is loaded.
 */

/** The texture of plates and firms, pixels on a side. Plates take the top 256 rows. */
export const ATLAS = 1024;
export const PANEL = { wide: 512, tall: 128, top: 256 } as const;

export interface Firm {
  readonly name: string;
  readonly line: string;
  /** sRGB: the paint of the vehicle, and of the lettering. */
  readonly paint: number;
  readonly ink: number;
  readonly accent: number;
  readonly mark: 'box' | 'loaf' | 'bolt' | 'goat' | 'fish' | 'cup' | 'bubbles' | 'moon';
}

/** At most twelve: two to a row. */
export const FIRMS: readonly Firm[] = [
  // Vans.
  { name: 'PIPKIN', line: 'PARCELS  •  WE KNOCK TWICE', paint: 0xe9ab12, ink: 0x1c1b22, accent: 0xb3261c, mark: 'box' },
  { name: 'PROOFWOBBLE', line: 'BAKERY  •  WARM BEFORE DAWN', paint: 0xe9e0c6, ink: 0x5a2f16, accent: 0xc8702a, mark: 'loaf' },
  { name: 'QUICKSTOAT', line: 'COURIERS  •  SAME DAY, MOSTLY', paint: 0x0f7d80, ink: 0xf4f1e4, accent: 0xf2b41c, mark: 'bolt' },
  // Freight.
  { name: 'TUMBLEGOAT', line: 'MOVERS  •  WE DROP NOTHING', paint: 0x1e5b3a, ink: 0xf0ead2, accent: 0xe8a21a, mark: 'goat' },
  { name: 'PUFFIN & PLAICE', line: 'FRESH FISH, FAIRLY', paint: 0x1d4e8f, ink: 0xf2f5f4, accent: 0xf07c2a, mark: 'fish' },
  { name: 'KETTLEWICK', line: 'TEA  •  STEEPED IN PATIENCE', paint: 0x7c1f1c, ink: 0xf3e6c4, accent: 0xd8a63c, mark: 'cup' },
  { name: 'GLIMFIZZ', line: 'SPARKLING  •  ALARMINGLY PINK', paint: 0xc0247a, ink: 0xfdf6ee, accent: 0x35d0c6, mark: 'bubbles' },
  // Adverts.
  { name: 'DOZELBY BEDS', line: 'GO ON, HAVE A LIE DOWN', paint: 0x1c2250, ink: 0xf1eee0, accent: 0xf4c84a, mark: 'moon' },
];

export interface Livery {
  readonly style: Style;
  readonly firms: readonly number[];
  /** Share of this type that carries one. */
  readonly share: number;
  /** Whether the whole vehicle is painted in the firm's colour; a bus keeps its own and carries an advert. */
  readonly repaint: boolean;
}

/** By type name. */
export const LIVERIES: Readonly<Record<string, Livery>> = {
  parcelvan: { style: STYLE.parcel, firms: [0, 1, 2], share: 1, repaint: true },
  lorry: { style: STYLE.freight, firms: [3, 4, 5, 6, 7], share: 0.7, repaint: true },
  truck: { style: STYLE.boxed, firms: [0, 3, 4, 5, 6], share: 0.65, repaint: true },
  bus: { style: STYLE.advert, firms: [6, 7, 1, 5], share: 0.75, repaint: false },
};

const fraction = (v: number) => v - Math.floor(v);

/**
 * The firm on a vehicle, by its place in FIRMS, or -1. It follows from the variant, so a vehicle keeps it for life.
 */
export function firmOf(livery: Livery, variant: number): number {
  if (fraction(variant * 43.1) >= livery.share) return -1;
  return livery.firms[Math.floor(fraction(variant * 29.7) * livery.firms.length)]!;
}

/** The seed that tells the shader which firm it is, and still varies dirt and plate. */
export const firmSeed = (firm: number, variant: number) => (firm + 0.02 + 0.96 * fraction(variant * 61.7)) / FIRMS.length;

const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;

function mark(g: CanvasRenderingContext2D, kind: Firm['mark'], ink: string, accent: string, paint: string): void {
  const disc = (x: number, y: number, r: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, 2 * Math.PI);
    g.fill();
  };
  const poly = (color: string, points: readonly number[]) => {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!);
    g.fill();
  };
  // Drawn about (0, 0), 88 across.
  disc(0, 0, 46, ink);
  disc(0, 0, 40, paint);
  if (kind === 'box') {
    poly(accent, [-22, -10, 0, -20, 22, -10, 0, 0]);
    poly(ink, [-22, -7, -2, 3, -2, 26, -22, 16]);
    poly(ink, [22, -7, 2, 3, 2, 26, 22, 16]);
  } else if (kind === 'loaf') {
    disc(-13, 0, 14, accent);
    disc(3, -6, 17, accent);
    disc(17, 1, 13, accent);
    g.fillStyle = accent;
    g.fillRect(-27, 0, 57, 18);
    g.fillStyle = ink;
    for (const x of [-12, 2, 16]) g.fillRect(x, -8, 3, 14);
  } else if (kind === 'bolt') {
    poly(accent, [8, -32, -18, 6, -2, 6, -10, 32, 20, -8, 4, -8]);
  } else if (kind === 'goat') {
    poly(ink, [-14, -8, 14, -8, 8, 20, 0, 28, -8, 20]);
    poly(accent, [-12, -8, -28, -28, -18, -30, -5, -12]);
    poly(accent, [12, -8, 28, -28, 18, -30, 5, -12]);
    disc(-7, 1, 3, paint);
    disc(7, 1, 3, paint);
  } else if (kind === 'fish') {
    poly(accent, [-26, 0, -10, -15, 10, -12, 20, 0, 10, 12, -10, 15]);
    poly(accent, [16, 0, 32, -15, 30, 15]);
    disc(-13, -3, 3.5, ink);
  } else if (kind === 'cup') {
    poly(ink, [-22, -4, 16, -4, 12, 22, -18, 22]);
    g.strokeStyle = ink;
    g.lineWidth = 6;
    g.beginPath();
    g.arc(18, 6, 9, -1.6, 1.6);
    g.stroke();
    g.strokeStyle = accent;
    g.lineWidth = 5;
    for (const x of [-12, 4]) {
      g.beginPath();
      g.moveTo(x, -10);
      g.bezierCurveTo(x + 9, -17, x - 9, -22, x, -30);
      g.stroke();
    }
  } else if (kind === 'bubbles') {
    for (const [x, y, r] of [[-12, 10, 15], [12, -2, 12], [-4, -18, 8], [17, 20, 6]] as const) {
      disc(x, y, r, accent);
      disc(x - r * 0.3, y - r * 0.3, r * 0.28, ink);
    }
  } else {
    disc(-2, 0, 26, accent);
    disc(10, -8, 22, paint);
    for (const [x, y] of [[16, 8], [22, -12]] as const) disc(x, y, 3.5, ink);
  }
}

/** Draws every firm's panel. */
export function drawFirms(g: CanvasRenderingContext2D): void {
  const { wide, tall, top } = PANEL;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [i, firm] of FIRMS.entries()) {
    const [x, y] = [(i % 2) * wide, top + Math.floor(i / 2) * tall];
    const [paint, ink, accent] = [css(firm.paint), css(firm.ink), css(firm.accent)];
    g.save();
    g.beginPath();
    g.rect(x, y, wide, tall);
    g.clip();
    g.fillStyle = paint;
    g.fillRect(x, y, wide, tall);
    g.translate(x + 64, y + 62);
    mark(g, firm.mark, ink, accent, paint);
    g.translate(-64, -62);
    g.fillStyle = ink;
    g.font = 'italic bold 68px "Arial Narrow", Arial, sans-serif';
    g.fillText(firm.name, 310, 49, 370);
    g.fillStyle = accent;
    g.fillRect(128, 85, 364, 5);
    g.fillStyle = ink;
    g.font = 'bold 24px "Arial Narrow", Arial, sans-serif';
    g.fillText(firm.line, 310, 108, 370);
    g.restore();
  }
}
