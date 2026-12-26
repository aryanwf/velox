import { DataTexture, LinearFilter, RepeatWrapping, RGFormat, type IUniform, type Texture } from 'three';
import { lerpState, type FrameInfo, type VehicleSpec, type VehicleState } from '../../core/types';
import { HERO_SPEC, TRAFFIC_SPECS } from '../../core/vehicleSpecs';

/** Pixels across the road and along it, and the metres they cover. Along the road the picture repeats. */
const ACROSS = 512;
const ALONG = 512;
const WIDE = 20;
const LONG = 128;
const ROW = LONG / ALONG;
const PIXEL = WIDE / ACROSS;
/** Everything further ahead than this is wiped, because it still shows what lay there one length ago. */
const AHEAD = 90;
/** A car that moves further than this between two frames was placed there, not driven. */
const JUMP = 12;

/** Tracks pressed into the snow by every car, in road coordinates. Red is the depth, green the place across the tyre. */
export class TyreTracks {
  private readonly data = new Uint8Array(ACROSS * ALONG * 2);
  private readonly texture: DataTexture;
  /** Last place of each wheel, by car: s and x, four times. */
  private readonly last = new Map<number, Float64Array>();
  private wiped = Number.NaN;
  readonly uniforms: { readonly uTyres: IUniform<Texture> };

  constructor() {
    this.texture = new DataTexture(this.data, ACROSS, ALONG, RGFormat);
    this.texture.wrapT = RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    this.uniforms = { uTyres: { value: this.texture } };
  }

  update({ sim, alpha }: FrameInfo): void {
    this.wipe(Math.floor((sim.player.s + AHEAD) / ROW));
    this.drive(-1, sim.player, HERO_SPEC, alpha);
    for (const car of sim.traffic) {
      const away = car.s - sim.player.s;
      if (away > -24 && away < AHEAD - 6) this.drive(car.id, car, TRAFFIC_SPECS[car.type]!, alpha);
      else this.last.delete(car.id);
    }
    this.texture.needsUpdate = true;
  }

  private wipe(row: number): void {
    let from = this.wiped + 1;
    // After a restart nothing in the picture is right any more.
    if (!(row >= this.wiped && row - this.wiped < ALONG)) {
      this.last.clear();
      from = row - ALONG + 1;
    }
    for (let r = from; r <= row; r++) {
      const o = (((r % ALONG) + ALONG) % ALONG) * ACROSS * 2;
      this.data.fill(0, o, o + ACROSS * 2);
    }
    this.wiped = row;
  }

  private drive(id: number, car: VehicleState, spec: VehicleSpec, alpha: number): void {
    const { s, x, yaw } = lerpState(car, alpha);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    let last = this.last.get(id);
    const fresh = !last;
    if (!last) this.last.set(id, (last = new Float64Array(8)));
    for (let i = 0; i < 4; i++) {
      const wheel = spec.wheels[i];
      if (!wheel) continue;
      const [wx, , wz] = wheel.position;
      // Vehicle space has its nose towards -Z, and s grows that way.
      const ws = s - (wz * cos - wx * sin);
      const at = x + wx * cos + wz * sin;
      if (!fresh && Math.abs(ws - last[i * 2]!) < JUMP) this.press(last[i * 2]!, last[i * 2 + 1]!, ws, at, wheel.width);
      last[i * 2] = ws;
      last[i * 2 + 1] = at;
    }
  }

  private press(s0: number, x0: number, s1: number, x1: number, width: number): void {
    const from = Math.floor(Math.min(s0, s1) / ROW);
    const to = Math.floor(Math.max(s0, s1) / ROW);
    const half = Math.max(0.09, width / 2);
    for (let r = from; r <= to; r++) {
      const t = s1 === s0 ? 1 : Math.min(1, Math.max(0, ((r + 0.5) * ROW - s0) / (s1 - s0)));
      const x = x0 + (x1 - x0) * t;
      const first = Math.max(0, Math.floor((x - half + WIDE / 2) / PIXEL));
      const end = Math.min(ACROSS - 1, Math.ceil((x + half + WIDE / 2) / PIXEL));
      const row = (((r % ALONG) + ALONG) % ALONG) * ACROSS;
      for (let p = first; p <= end; p++) {
        const u = ((p + 0.5) * PIXEL - WIDE / 2 - x) / half;
        const depth = Math.round(255 * Math.min(1, Math.max(0, (1.15 - Math.abs(u)) * 4)));
        const o = (row + p) * 2;
        if (depth < this.data[o]!) continue;
        this.data[o] = depth;
        this.data[o + 1] = Math.round(255 * Math.min(1, Math.max(0, u * 0.5 + 0.5)));
      }
    }
  }
}

/** Depth 0..1 and place across the tyre 0..1. */
export const TYRES_GLSL = /* glsl */ `
uniform sampler2D uTyres;
vec2 tyresAt(vec2 p) {
  vec2 t = texture2D(uTyres, vec2(p.x / ${WIDE}.0 + 0.5, p.y / ${LONG}.0)).rg;
  return vec2(abs(p.x) < ${WIDE / 2 - 0.1} ? t.x : 0.0, t.y);
}
`;
