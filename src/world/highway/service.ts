import { CanvasTexture, SRGBColorSpace, type BufferGeometry, type Color } from 'three';
import type { Rng } from '../../core/rng';
import { f } from './glsl';
import type { Prop } from './lapProps';
import { sheet, SERVICE_EDGE, SERVICE_HALF, type Junction } from './ramps';
import type { CrossSection } from './section';

/** Metres across the forecourt, from the drive next to the motorway to the last truck. */
const DEPTH = 76;
/** Lamps on the forecourt: spacing along the road, and the two rows across. */
const LAMPS = { along: 50, rows: [14, 58], height: 10 } as const;

export interface Services {
  readonly s: number;
  readonly x: number;
}

export const servicesAt = (junction: Junction, c: CrossSection): Services => ({ s: junction.middle, x: c.rightMost + SERVICE_EDGE });

/** Forecourt: aRoad.x runs across it. Its first row is SERVICE_HALF + 2 before the middle. */
export function forecourt(at: Services): BufferGeometry {
  // It drops away into the snow all round.
  const row = (along: number, y: number) => ({
    s: at.s + along,
    line: [-2, 0, 24, 50, DEPTH, DEPTH + 2].map((d) => ({ x: at.x + d, y: d < 0 || d > DEPTH ? -0.7 : y, a: d })),
  });
  const rows = [row(-SERVICE_HALF - 2, -0.7)];
  for (let along = -SERVICE_HALF; along <= SERVICE_HALF; along += 4) rows.push(row(along, 0));
  rows.push(row(SERVICE_HALF + 2, -0.7));
  return sheet(rows, 0);
}

/** Asphalt with bays, drifts between them and the light of its own lamps and of the canopy. */
export const forecourtSurface = (at: Services) => /* glsl */ `
vec2 lot = vec2(vNsrStraight.x - ${f(at.x)}, hwLap(vNsrStraight.z) - ${f(at.s)});
float lotW = max(max(abs(dFdx(vNsrStraight.z)), abs(dFdy(vNsrStraight.z))), 0.004);
float lotX = max(max(abs(dFdx(vNsrStraight.x)), abs(dFdy(vNsrStraight.x))), 0.004);
float lotCloud = hwFbm(lot * 0.23);
diffuseColor.rgb = vec3(0.07, 0.074, 0.08) * mix(0.7, 1.3, lotCloud) * mix(0.85, 1.15, hwNoise(lot * 7.0));
// Bays for cars in the middle, long ones for trucks at the back.
float lotBay = hwStripe(lot.y, 2.7, 0.12, lotW) * step(34.0, lot.x) * step(lot.x, 39.0) * step(-20.0, lot.y);
lotBay = max(lotBay, hwStripe(lot.y, 4.4, 0.14, lotW) * step(56.0, lot.x) * step(lot.x, 74.0));
lotBay = max(lotBay, hwBand(lot.x - 11.0, 0.08, lotX) * hwStripe(lot.y, 6.0, 3.0, lotW));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5), lotBay * smoothstep(0.3, 0.5, hwFbm(lot * 1.9)));
float lotSnow = smoothstep(0.6, 0.78, lotCloud + 0.12 * hwNoise(lot * 1.7) + 0.3 * smoothstep(70.0, 76.0, lot.x) + 0.4 * smoothstep(1.6, 0.0, lot.x)
  + 0.4 * smoothstep(147.0, 150.0, abs(lot.y)) * step(9.0, lot.x));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.59, 0.66), lotSnow);
vec3 lotLight = vec3(0.0);
for (int i = 0; i < 2; i++) {
  float row = i == 0 ? ${f(LAMPS.rows[0])} : ${f(LAMPS.rows[1])};
  vec3 d = vec3(row - lot.x, ${f(LAMPS.height)}, (fract(lot.y / ${f(LAMPS.along)} + 0.5) - 0.5) * ${f(LAMPS.along)});
  float r2 = dot(d, d);
  lotLight += vec3(0.86, 0.94, 1.0) * 170.0 * d.y / (r2 * sqrt(r2));
}
vec2 lotFuel = max(abs(lot - vec2(22.0, -78.0)) - vec2(7.0, 15.0), 0.0);
lotLight += vec3(1.0, 0.97, 0.9) * 3.2 * exp(-dot(lotFuel, lotFuel) / 20.0);
vec2 lotShop = max(abs(lot - vec2(34.0, -45.0)) - vec2(2.0, 16.0), 0.0);
lotLight += vec3(1.0, 0.82, 0.55) * 1.3 * exp(-dot(lotShop, lotShop) / 26.0);
`;

export const FORECOURT_GLOW = 'totalEmissiveRadiance += diffuseColor.rgb * lotLight * uHwLamps * 0.3183;';

/** Where the solid things stand, as offsets from the middle of the forecourt. */
export function placeServices(at: Services, rng: Rng, lamp: Color): Record<'canopy' | 'shop' | 'pylon' | 'lampPosts' | 'cars' | 'trucks' | 'lights', Prop[]> {
  const place = (x: number, along: number, more: Partial<Prop> = {}): Prop => ({ s: at.s + along, x: at.x + x, ...more });
  const lampPosts: Prop[] = [];
  const lights: Prop[] = [];
  for (let along = -100; along <= 100; along += LAMPS.along) {
    for (const row of LAMPS.rows) {
      lampPosts.push(place(row, along));
      lights.push(place(row, along + 0.4, { y: LAMPS.height, color: lamp, scale: 0.9 }));
    }
  }
  const cars: Prop[] = [];
  for (let bay = 0; bay < 40; bay++) {
    if (rng.chance(0.5)) cars.push(place(36.6, -16.2 + (bay + 0.5) * 2.7, { yaw: Math.PI / 2 + (rng.chance(0.3) ? Math.PI : 0) }));
  }
  for (const along of [-84, -73]) cars.push(place(rng.chance(0.5) ? 18 : 26, along));
  const trucks: Prop[] = [];
  for (let bay = 0; bay < 50; bay++) {
    if (rng.chance(0.42)) trucks.push(place(65, -110 + (bay + 0.5) * 4.4, { yaw: -Math.PI / 2 }));
  }
  return { canopy: [place(22, -78)], shop: [place(41, -45)], pylon: [place(3.5, -128)], lampPosts, cars, trucks, lights };
}

/** Face of the pylon. The brand is invented. */
export function pylonFace(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0d2238';
  g.fillRect(0, 0, 256, 1024);
  g.fillStyle = '#ff7a1a';
  g.fillRect(0, 0, 256, 250);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 84px Arial, sans-serif';
  g.fillText('VARN', 128, 95, 220);
  g.font = 'bold 46px Arial, sans-serif';
  g.fillText('SKARN', 128, 180, 220);
  g.font = 'bold 44px Arial, sans-serif';
  ['Fuel', 'Food', 'Rest', 'Charge', '24 h'].forEach((word, i) => {
    g.fillStyle = i % 2 ? '#1a3a5a' : '#16304b';
    g.fillRect(14, 272 + i * 148, 228, 132);
    g.fillStyle = '#eaf2f8';
    g.fillText(word, 128, 340 + i * 148);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
