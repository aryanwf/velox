import { CanvasTexture, SRGBColorSpace } from 'three';
import type { VehicleConfig } from '../core/vehicleConfig';
import layout from './heroDecals.json';

type Cell = keyof typeof layout.cells;

/** Stickers of the rally cars, each with its own colours. Plain words on purpose: made-up company names turned out to exist. */
const STICKERS: readonly (readonly [cell: Cell, name: string, line: string, back: string, ink: string])[] = [
  ['stickerA', 'TYRES', 'STUDDED FOR WINTER', '#e8e8e4', '#a3161a'],
  ['stickerB', 'MOTOR OIL', 'COLD START', '#d8a912', '#14161a'],
  ['stickerC', 'LAMPS', 'FOR LONG NIGHTS', '#15181c', '#e9e6dc'],
  ['stickerD', 'BRAKES', 'DISCS AND PADS', '#1d4b8f', '#eef0f0'],
  ['stickerE', 'MOUNTAIN', 'RESCUE FUND', '#e8e8e4', '#1b5a3c'],
  ['stickerF', 'DAMPERS', 'GRAVEL AND SNOW', '#15181c', '#e06a1c'],
];

/** Every number gets a plate of its own. */
const plate = (number: string): string => `KV ${number.padStart(2, '0')}${10 + ((Number(number) * 37 + 23) % 90)}`;

/**
 * Lettering for one car, `size` pixels square from the origin of the canvas. No names of makers or companies.
 * Cells and placements are in heroDecals.json, which the Blender script reads too.
 */
export function drawDecals(g: CanvasRenderingContext2D, config: VehicleConfig, size: number): void {
  const inCell = (name: Cell, paint: (w: number, h: number) => void) => {
    const [x, y, w, h] = layout.cells[name] as [number, number, number, number];
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    paint(w, h);
    g.restore();
  };
  const text = (value: string, font: string, x: number, y: number, maxWidth: number, align: CanvasTextAlign = 'left') => {
    g.font = font;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(value, x, y, maxWidth);
  };
  /** Rows of short strokes: the small print on real panels, unreadable at this size. */
  const smallPrint = (x: number, y: number, w: number, rows: number) => {
    for (let r = 0; r < rows; r++) {
      for (let k = 0, at = x; at < x + w * (r === rows - 1 ? 0.6 : 1); k++) {
        const width = 6 + ((k * 7 + r * 5) % 11);
        g.fillRect(at, y + r * 11, width, 5);
        at += width + 4;
      }
    }
  };

  g.save();
  g.scale(size / layout.size, size / layout.size);
  letter();
  g.restore();

  function letter(): void {
    g.clearRect(0, 0, layout.size, layout.size);
    // Rally paint has too many colours for coloured lettering: black on it, and the number on a white plate.
    const plated = config.livery === 'splinter';
    const ink = plated ? '#101214' : config.paint.accent.color;
    g.fillStyle = ink;
    const works = config.livery !== 'none';

    inCell('number', (w, h) => {
      if (!config.number) return;
      if (plated) {
        g.fillStyle = '#eceeed';
        g.fillRect(6, 6, w - 12, h - 12);
        g.fillStyle = ink;
      }
      g.translate(w / 2, h / 2);
      g.scale(0.82, 1.18);
      text(config.number, 'bold 190px "Bahnschrift", "DIN Condensed", "Arial Narrow", sans-serif', 0, 8, w * 1.14, 'center');
    });
    inCell('plate', (w, h) => {
      g.fillStyle = '#b9c0ab';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = g.fillStyle = '#20302a';
      g.lineWidth = 6;
      g.strokeRect(12, 12, w - 24, h - 24);
      text(plate(config.number), 'bold 92px "Bahnschrift", "Consolas", monospace', w / 2, h / 2 + 14, w - 60, 'center');
      smallPrint(140, 26, 100, 1);
      for (const x of [30, w - 30]) {
        g.beginPath();
        g.arc(x, 30, 8, 0, 7);
        g.fill();
      }
    });
    if (!works) {
      return;
    }
    g.fillStyle = ink;
    inCell('replaced', (w, h) => text('L/R 2', '600 84px "Bahnschrift", "Arial Narrow", sans-serif', 8, h / 2 + 4, w - 16));
    inCell('service', (w) => {
      g.fillRect(4, 10, 40, 24);
      smallPrint(54, 12, w - 80, 3);
      g.fillRect(4, 58, w - 40, 3);
    });
    inCell('arrow', (w, h) => {
      g.strokeStyle = '#d8dad6';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(10, h - 18);
      g.quadraticCurveTo(w * 0.5, h - 20, w - 30, 24);
      g.moveTo(w - 62, 20);
      g.lineTo(w - 28, 22);
      g.lineTo(w - 38, 52);
      g.stroke();
    });
    inCell('hazard', (w, h) => {
      for (let x = 0; x < w; x += 34) {
        g.beginPath();
        g.moveTo(x + 14, 6);
        g.lineTo(x + 32, 6);
        g.lineTo(x + 18, h - 6);
        g.lineTo(x, h - 6);
        g.fill();
      }
    });
    inCell('bumperLeft', (_, h) => {
      smallPrint(6, 14, 300, 3);
      g.fillRect(330, 12, 150, h - 24);
      g.clearRect(340, 22, 40, h - 44);
      g.clearRect(392, 22, 78, 6);
    });
    inCell('bumperRight', (w, h) => {
      g.letterSpacing = '14px';
      text('WORKS', 'bold 50px "Bahnschrift", sans-serif', 6, h / 2 + 3, w - 12);
    });
    inCell('warning', (w) => {
      g.fillRect(6, 8, w - 60, 8);
      smallPrint(6, 28, w - 70, 4);
      g.beginPath();
      g.moveTo(20, 116);
      g.lineTo(38, 84);
      g.lineTo(56, 116);
      g.fill();
      smallPrint(70, 92, 120, 2);
    });
    inCell('nostep', (w, h) => text('NO STEP', '600 44px "Bahnschrift", sans-serif', 6, h / 2 + 2, w - 12));
    inCell('side', (_, h) => {
      text('WORKS', 'bold 74px "Bahnschrift", sans-serif', 6, 46, 330);
      smallPrint(8, 92, 260, 2);
      g.fillRect(360, 14, 14, h - 28);
      g.fillRect(384, 14, 34, h - 28);
      g.fillRect(428, 14, 74, h - 28);
    });
    if (config.model === 'hatch' || config.model === 'rally') {
      for (const [cell, name, line, back, letters] of STICKERS) {
        inCell(cell, (w, h) => {
          g.fillStyle = back;
          g.beginPath();
          g.roundRect(2, 2, w - 4, h - 4, 8);
          g.fill();
          g.fillStyle = letters;
          g.letterSpacing = '4px';
          text(name, 'bold 50px "Bahnschrift", "Arial Narrow", sans-serif', w / 2, 32, w - 28, 'center');
          g.letterSpacing = '6px';
          text(line, '600 17px "Bahnschrift", "Arial Narrow", sans-serif', w / 2, 65, w - 40, 'center');
        });
      }
      g.letterSpacing = '0px';
    }
    // On black parts the lettering is pale.
    g.fillStyle = '#a9aeb0';
    inCell('maker', (w, h) => text('WORKS RACING TEAM', 'bold 42px "Bahnschrift", sans-serif', 6, h / 2 + 2, w - 12));
    inCell('roof', (w, h) => text('CREW 7', 'bold 46px "Bahnschrift", sans-serif', 6, h / 2 + 2, w - 12));
    g.letterSpacing = '0px';
  }
}

/** The player's own lettering. */
export function createDecalAtlas(): { texture: CanvasTexture; draw(config: VehicleConfig): void } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = layout.size;
  const g = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  // glTF puts v = 0 at the top.
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return {
    texture,
    draw(config) {
      drawDecals(g, config, layout.size);
      texture.needsUpdate = true;
    },
  };
}
