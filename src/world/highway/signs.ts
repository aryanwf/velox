import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

/** All places and road numbers are invented. */
interface SignText {
  readonly route: string;
  readonly place: string;
  readonly via?: string;
  /** An arrow up for the lanes that go on, to the right for an exit. */
  readonly arrow: 'up' | 'right';
  readonly exit?: string;
}

export const SIGNS: readonly SignText[] = [
  { route: 'N14', place: 'Varnmoor', via: 'Centre', arrow: 'up' },
  { route: 'N14', place: 'Port Aldren', via: 'Harbour', arrow: 'up' },
  { route: 'N14', place: 'Eskholt', via: 'Skarrow', arrow: 'up' },
  { route: 'N14', place: 'Tarnwick', via: 'North', arrow: 'up' },
  { route: 'R27', place: 'Vessam Cross', via: 'Mill Lane', arrow: 'right', exit: '11' },
  { route: 'R9', place: 'Skarrow', via: 'Airfield', arrow: 'right', exit: '12' },
  { route: 'R31', place: 'Orrin Dale', via: 'Valley Road', arrow: 'right', exit: '14' },
  { route: 'N14', place: 'Skarn', via: 'Services', arrow: 'right', exit: '15' },
];

/** The atlas has two columns and four rows. */
export const SIGN_GRID = { columns: 2, rows: 4 } as const;
/** Metres. */
export const SIGN_SIZE = { width: 7.2, height: 2.7 } as const;

const FONT = '"Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif';

export function signAtlas(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1536;
  const g = canvas.getContext('2d')!;
  const w = canvas.width / SIGN_GRID.columns;
  const h = canvas.height / SIGN_GRID.rows;
  SIGNS.forEach((sign, i) => {
    g.save();
    g.translate((i % SIGN_GRID.columns) * w, Math.floor(i / SIGN_GRID.columns) * h);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.fillStyle = '#0b5a43';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#eef3ee';
    g.lineWidth = 9;
    g.beginPath();
    g.roundRect(16, 16, w - 32, h - 32, 26);
    g.stroke();

    g.textBaseline = 'middle';
    g.fillStyle = sign.route.startsWith('N') ? '#b3261e' : '#d9a514';
    g.beginPath();
    g.roundRect(52, 62, 190, 104, 14);
    g.fill();
    g.lineWidth = 6;
    g.stroke();
    g.fillStyle = sign.route.startsWith('N') ? '#ffffff' : '#101010';
    g.font = `bold 82px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(sign.route, 147, 118);

    g.fillStyle = '#f4f7f3';
    g.textAlign = 'left';
    g.font = `bold 124px ${FONT}`;
    g.fillText(sign.place, 282, 120, w - 282 - 190);
    g.font = `bold 74px ${FONT}`;
    if (sign.via) g.fillText(sign.via, 282, 270);
    if (sign.exit) g.fillText(`Exit ${sign.exit}`, 56, 270);

    g.translate(w - 108, h / 2);
    if (sign.arrow === 'right') g.rotate(Math.PI / 4);
    g.beginPath();
    for (const [x, y] of [[-15, 110], [-15, -40], [-56, 4], [-56, -44], [0, -112], [56, -44], [56, 4], [15, -40], [15, 110]] as const) g.lineTo(x, y);
    g.closePath();
    g.fill();
    g.restore();
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 16;
  return texture;
}
