import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

/**
 * The signs of the Moorland Motorway. One system for everything that stands beside or over the road:
 * - aubergine panels with cream lettering
 * - a heather block with the arrow, on the side to take: left edge for the lanes that go on, right edge for an exit
 * - road numbers without letters, in a cream hexagon at the lower corner across from the arrow
 */
export const SIGN_COLORS = { panel: '#33203d', deep: '#24152c', cream: '#f4e8cf', heather: '#c79ad6', ember: '#e8b98a' } as const;
const FONT = '"Trebuchet MS", "DejaVu Sans", Verdana, sans-serif';

/** Plain words instead of place names. */
interface SignText {
  readonly road: string;
  readonly place: string;
  readonly via?: string;
  readonly arrow: 'on' | 'exit';
}

export const SIGNS: readonly SignText[] = [
  { road: '14', place: 'City Centre', via: 'Old Town', arrow: 'on' },
  { road: '14', place: 'Harbour', via: 'Docks', arrow: 'on' },
  { road: '14', place: 'Moorland', via: 'Airfield', arrow: 'on' },
  { road: '14', place: 'North', via: 'Lakes', arrow: 'on' },
  { road: '27', place: 'Old Mill', via: 'Mill Lane', arrow: 'exit' },
  { road: '9', place: 'Airfield', via: 'Freight', arrow: 'exit' },
  { road: '31', place: 'Valley', via: 'Valley Road', arrow: 'exit' },
  { road: '14', place: 'Services', via: 'Fuel, food, rest', arrow: 'exit' },
];

/** The atlas has two columns and four rows. */
export const SIGN_GRID = { columns: 2, rows: 4 } as const;
/** Metres. */
export const SIGN_SIZE = { width: 8, height: 2.4 } as const;

/** A hexagon standing on its flat side, with a number in it. */
export function roadNumber(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number): void {
  g.fillStyle = SIGN_COLORS.cream;
  g.beginPath();
  for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos((i * Math.PI) / 3) * size * 1.12, y + Math.sin((i * Math.PI) / 3) * size);
  g.closePath();
  g.fill();
  g.fillStyle = SIGN_COLORS.panel;
  g.font = `bold ${Math.round(size * 1.05)}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y + size * 0.05);
}

/** An open chevron over a dot, pointing up, or up and to the right. */
function arrow(g: CanvasRenderingContext2D, x: number, y: number, turn: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.strokeStyle = g.fillStyle = SIGN_COLORS.deep;
  g.lineWidth = 26;
  g.lineJoin = g.lineCap = 'round';
  for (const at of [-62, 2]) {
    g.beginPath();
    g.moveTo(-52, at + 46);
    g.lineTo(0, at);
    g.lineTo(52, at + 46);
    g.stroke();
  }
  g.beginPath();
  g.arc(0, 86, 15, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

export function signAtlas(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1228;
  const g = canvas.getContext('2d')!;
  const w = canvas.width / SIGN_GRID.columns;
  const h = canvas.height / SIGN_GRID.rows;
  const block = 196;
  SIGNS.forEach((sign, i) => {
    const exit = sign.arrow === 'exit';
    g.save();
    g.translate((i % SIGN_GRID.columns) * w, Math.floor(i / SIGN_GRID.columns) * h);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.fillStyle = SIGN_COLORS.panel;
    g.fillRect(0, 0, w, h);
    // The block leans towards the way on.
    g.fillStyle = exit ? SIGN_COLORS.ember : SIGN_COLORS.heather;
    g.beginPath();
    for (const [x, y] of exit ? [[w, 0], [w - block + 34, 0], [w - block - 34, h], [w, h]] as const : [[0, 0], [block + 34, 0], [block - 34, h], [0, h]] as const) g.lineTo(x, y);
    g.closePath();
    g.fill();
    arrow(g, exit ? w - block / 2 + 6 : block / 2 - 6, h / 2, exit ? Math.PI / 4 : 0);

    const from = exit ? 46 : block + 62;
    const room = w - block - 108;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = SIGN_COLORS.cream;
    g.font = `bold 118px ${FONT}`;
    g.fillText(sign.place, from, h * 0.34, room);
    g.fillStyle = exit ? SIGN_COLORS.ember : SIGN_COLORS.heather;
    g.fillRect(from, h * 0.6, room * 0.68, 7);
    g.font = `66px ${FONT}`;
    if (sign.via) g.fillText(sign.via, from, h * 0.79, room * 0.7);
    roadNumber(g, sign.road, exit ? w - block - 118 : w - 92, h * 0.74, 62);
    g.restore();
  });
  return finish(canvas, 16);
}

/** Square plate that announces a speed camera: an eye over the line that it watches. */
export function cameraPlate(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = SIGN_COLORS.panel;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = SIGN_COLORS.ember;
  g.fillRect(0, 196, 256, 60);
  g.fillStyle = SIGN_COLORS.cream;
  g.beginPath();
  g.moveTo(28, 104);
  g.quadraticCurveTo(128, 4, 228, 104);
  g.quadraticCurveTo(128, 204, 28, 104);
  g.fill();
  g.fillStyle = SIGN_COLORS.panel;
  g.beginPath();
  g.arc(128, 104, 38, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = SIGN_COLORS.ember;
  g.beginPath();
  g.arc(128, 104, 15, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = SIGN_COLORS.deep;
  for (let x = 14; x < 256; x += 48) g.fillRect(x, 218, 30, 16);
  return finish(canvas, 8);
}

/** Tall board at the services: what there is, and the number of the road. */
export function servicesBoard(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  g.fillStyle = SIGN_COLORS.panel;
  g.fillRect(0, 0, 256, 1024);
  g.fillStyle = SIGN_COLORS.heather;
  g.beginPath();
  for (const [x, y] of [[0, 0], [256, 0], [256, 214], [0, 268]] as const) g.lineTo(x, y);
  g.fill();
  roadNumber(g, '14', 128, 112, 78);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  ['Fuel', 'Food', 'Rest', 'Charge', 'Open'].forEach((word, i) => {
    const y = 344 + i * 142;
    g.fillStyle = SIGN_COLORS.cream;
    g.font = `bold 56px ${FONT}`;
    g.fillText(word, 128, y, 214);
    g.fillStyle = SIGN_COLORS.ember;
    if (i < 4) g.fillRect(70, y + 66, 116, 6);
  });
  return finish(canvas, 8);
}

function finish(canvas: HTMLCanvasElement, anisotropy: number): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = anisotropy;
  return texture;
}
