import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RepeatWrapping, RGBAFormat, type IUniform, type Texture } from 'three';
import type { Rng } from '../../core/rng';
import type { Relief, Track } from '../../core/track';

const NOISE = 256;
/** Metres between samples of the profile along the road, and how far it reaches past both ends. */
const STEP = 8;
const BEFORE = 256;
const AFTER = 1024;
const ROWS = 3;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** What changes along the road, for one side where it says so. */
export interface Profile {
  /** Road edge. */
  half: number;
  /** Metres of level ice between the road edge and the shore; 0 on land. */
  shore: number;
  bank: readonly [left: number, right: number];
  /** Metres from the centre line that content may use. */
  room: readonly [left: number, right: number];
  /** Rise of the valley side per metre. */
  slope: readonly [left: number, right: number];
  /** 0 land .. 1 frozen lake. */
  lake: number;
  /** 0..1 level, trodden ground beside the road, where cars stop after the finish. */
  apron: number;
}

/**
 * The shape of the snow around the road, relative to the height of the road. The shaders and the CPU read the same
 * two tables, so trees, wheels and the picture agree.
 */
export class SnowField {
  private readonly noise = new Float32Array(NOISE * NOISE * 4);
  private readonly table: Float32Array;
  private readonly count: number;
  readonly uniforms: {
    readonly uSnowNoise: IUniform<Texture>;
    readonly uSnowTable: IUniform<Texture>;
    readonly uSnowOrigin: IUniform<number>;
  };

  constructor(
    private readonly track: Track,
    rng: Rng,
  ) {
    for (let c = 0; c < 4; c++) this.fillNoise(c, rng.fork('noise', c));
    this.count = Math.ceil((track.length + BEFORE + AFTER) / STEP);
    this.table = new Float32Array(this.count * ROWS * 4);
    this.fillTable();
    const texture = (data: Float32Array, w: number, h: number) => {
      const t = new DataTexture(Uint16Array.from(data, (v) => DataUtils.toHalfFloat(v)), w, h, RGBAFormat, HalfFloatType);
      t.magFilter = t.minFilter = LinearFilter;
      t.needsUpdate = true;
      return t;
    };
    const noise = texture(this.noise, NOISE, NOISE);
    noise.wrapS = noise.wrapT = RepeatWrapping;
    this.uniforms = {
      uSnowNoise: { value: noise },
      uSnowTable: { value: texture(this.table, this.count, ROWS) },
      uSnowOrigin: { value: 0 },
    };
  }

  /** Four independent layers of tileable cloud noise, 0..1. */
  private fillNoise(channel: number, rng: Rng): void {
    const sum = new Float32Array(NOISE * NOISE);
    let weight = 0.5;
    for (let cells = 4; cells <= 64; cells *= 2, weight *= 0.52) {
      const grid = Float32Array.from({ length: cells * cells }, () => rng.next());
      for (let y = 0; y < NOISE; y++) {
        for (let x = 0; x < NOISE; x++) {
          const u = (x / NOISE) * cells;
          const v = (y / NOISE) * cells;
          const i = Math.floor(u);
          const j = Math.floor(v);
          const a = smooth(0, 1, u - i);
          const b = smooth(0, 1, v - j);
          const at = (p: number, q: number) => grid[(q % cells) * cells + (p % cells)]!;
          sum[y * NOISE + x]! += weight * mix(mix(at(i, j), at(i + 1, j), a), mix(at(i, j + 1), at(i + 1, j + 1), a), b);
        }
      }
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of sum) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    sum.forEach((v, i) => (this.noise[i * 4 + channel] = (v - lo) / (hi - lo)));
  }

  private fillTable(): void {
    const { track, table, count } = this;
    const ice = (s: number) => (s > 0 && s < track.length && track.segment(s).surface === 'ice' ? 1 : 0);
    // Distance to the nearest end of the ice, in both directions.
    const inside = new Float32Array(count);
    let run = 0;
    for (let i = 0; i < count; i++) inside[i] = run = ice(i * STEP - BEFORE) ? run + STEP : 0;
    run = 0;
    for (let i = count - 1; i >= 0; i--) inside[i] = Math.min(inside[i]!, (run = ice(i * STEP - BEFORE) ? run + STEP : 0));
    for (let i = 0; i < count; i++) {
      const s = i * STEP - BEFORE;
      const at = clamp(s, 0, track.length - 1);
      let half = 0;
      let lake = 0;
      for (let d = -16; d <= 16; d += 4) {
        half += track.halfWidth(clamp(at + d, 0, track.length - 1)) / 9;
        lake += ice(at + d) / 9;
      }
      const room = [-1, 1].map((side) => {
        let least = 200;
        for (let d = -16; d <= 16; d += 8) least = Math.min(least, track.room(clamp(at + d, 0, track.length - 1), side as -1 | 1));
        return Math.max(half + 6, least);
      }) as [number, number];
      const shore = Math.min(150 * Math.sqrt(clamp(inside[i]! / 130)), Math.min(...room) - half - 14);
      const calm = 1 - lake;
      const bank = (row: number) => mix(0.3, 1.35, smooth(0.25, 0.8, this.noiseAt(s / 260, row, 1))) * mix(0.45, 1, calm);
      const slope = (row: number) => mix(-0.1, 0.3, this.noiseAt(s / 1400, row, 2)) * mix(0.25, 1, calm);
      table.set([half, Math.max(0, shore), bank(0.13), bank(0.61)], i * 4);
      table.set([room[0], room[1], slope(0.27), slope(0.79)], (count + i) * 4);
      const apron = track.closed ? 0 : smooth(track.length - 176, track.length - 160, s) * (1 - smooth(track.length - 12, track.length + 4, s));
      table.set([lake, this.noiseAt(s / 700, 0.4, 3), apron, 0], (2 * count + i) * 4);
    }
  }

  /** Bilinear and repeating, as the texture unit does it. u and v count tiles. */
  private noiseAt(u: number, v: number, channel: number): number {
    const x = (u - Math.floor(u)) * NOISE - 0.5;
    const y = (v - Math.floor(v)) * NOISE - 0.5;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const at = (p: number, q: number) => this.noise[((((q % NOISE) + NOISE) % NOISE) * NOISE + (((p % NOISE) + NOISE) % NOISE)) * 4 + channel]!;
    return mix(mix(at(i, j), at(i + 1, j), x - i), mix(at(i, j + 1), at(i + 1, j + 1), x - i), y - j);
  }

  private tableAt(s: number, row: number, channel: number): number {
    const at = clamp((s + BEFORE) / STEP, 0, this.count - 1.001);
    const i = Math.floor(at);
    const o = row * this.count * 4 + channel;
    return mix(this.table[o + i * 4]!, this.table[o + i * 4 + 4]!, at - i);
  }

  profile(s: number): Profile {
    const t = (row: number, channel: number) => this.tableAt(s, row, channel);
    return { half: t(0, 0), shore: t(0, 1), bank: [t(0, 2), t(0, 3)], room: [t(1, 0), t(1, 1)], slope: [t(1, 2), t(1, 3)], lake: t(2, 0), apron: t(2, 2) };
  }

  /** Metres of snow, as drawn, above the road at the same s. snowHeight() in the shader repeats this. */
  height(s: number, x: number): number {
    const side = x < 0 ? 0 : 1;
    const d = Math.abs(x) - this.tableAt(s, 0, 0) - this.tableAt(s, 0, 1);
    if (d < -1) return 0;
    const lumps = this.noiseAt(x / 22, s / 22, 1) - 0.5;
    const edge = smooth(-0.15, 1.5, d + lumps * 0.8);
    const bank = edge * this.tableAt(s, 0, 2 + side) * (1 + 1.1 * lumps);
    const floor = 0.35 * edge + 0.9 * lumps * smooth(1, 6, d);
    let h = mix(bank, floor, smooth(1.6, 8, d));
    // Pillows of snow over whatever lies beneath.
    h += smooth(0.8, 3, d) * (this.noiseAt(x / 11, s / 11, 2) - 0.5) * 0.42;
    h += smooth(6, 50, d) * (this.noiseAt(x / 120, s / 120, 0) - 0.5) * 9;
    h += this.tableAt(s, 1, 2 + side) * Math.min(90, Math.max(0, d - 7));
    return mix(h, 0.06 * edge, this.tableAt(s, 2, 2) * (1 - smooth(15, 26, d)));
  }

  /**
   * What a tyre stands on. It sinks into loose snow, so the bank it feels is lower than the one it sees, and rises over
   * a car's width instead of a wheel's. Further out, where no car gets, it meets the drawn height.
   */
  readonly relief: Relief = {
    height: (s, x) => {
      const d = Math.abs(x) - this.tableAt(s, 0, 0) - this.tableAt(s, 0, 1);
      if (d <= 0) return 0;
      const firm = mix(0.45 * smooth(0, 3.2, d), 1, smooth(9, 20, d));
      return Math.max(0, this.height(s, x)) * firm;
    },
    kind: (s, x) => {
      const out = Math.abs(x) - this.tableAt(s, 0, 0);
      const shore = this.tableAt(s, 0, 1);
      if (this.tableAt(s, 2, 0) > 0.5 && out < shore) return this.drift(s, x, out - shore) > 0.5 ? 'packedSnow' : 'ice';
      if (out > 0) return this.tableAt(s, 2, 2) > 0.5 ? 'packedSnow' : 'deepSnow';
      return this.ice(s, x) > 0.5 ? 'ice' : null;
    },
  };

  /** 0 open .. 1 dense: how likely a spot is to have a tree. */
  forest(s: number, x: number): number {
    const wide = this.noiseAt(s / 520, x > 0 ? 0.2 : 0.7, 2);
    const local = this.noiseAt(x / 60, s / 60, 3);
    return clamp(smooth(0.18, 0.42, wide * 0.7 + local * 0.45));
  }

  /** 0..1, how icy the packed road is: what shines is slippery. The shader of the ground repeats this. */
  ice(s: number, x: number): number {
    const wide = smooth(0.6, 0.72, this.noiseAt(x / 34, s / 90, 3));
    if (wide === 0) return 0;
    return wide * smooth(0.35, 0.62, this.noiseAt(x / 5.3, s / 5.3, 1) + 0.25 * this.noiseAt(x / 22, s / 22, 2));
  }

  /** 0 bare ice .. 1 snow blown over the lake; `past` is metres beyond the shore. As in the shader, bar its finest grain. */
  private drift(s: number, x: number, past: number): number {
    let v = this.noiseAt(x / 38, s / 21, 2) * 0.62 + this.noiseAt(x / 5.3, s / 5.3, 0) * 0.24 + 0.07;
    if (Math.abs(x) < this.tableAt(s, 0, 0)) v -= 0.05;
    return smooth(0.555, 0.635, v + 0.16 * smooth(-22, 2, past));
  }
}

export const FIELD_GLSL = /* glsl */ `
uniform sampler2D uSnowNoise;
uniform sampler2D uSnowTable;
uniform float uSnowOrigin;

vec4 snowTable(float s, float row) {
  float n = float(textureSize(uSnowTable, 0).x);
  return textureLod(uSnowTable, vec2(((s + ${BEFORE}.0) / ${STEP}.0 + 0.5) / n, (row + 0.5) / ${ROWS}.0), 0.0);
}

/** Repeats SnowField.height(). */
float snowHeight(float s, float x) {
  vec4 p = snowTable(s, 0.0);
  float side = step(0.0, x);
  float d = abs(x) - p.x - p.y;
  if (d < -1.0) return 0.0;
  vec4 q = snowTable(s, 1.0);
  float lumps = textureLod(uSnowNoise, vec2(x, s) / 22.0, 0.0).g - 0.5;
  float edge = smoothstep(-0.15, 1.5, d + lumps * 0.8);
  float bank = edge * mix(p.z, p.w, side) * (1.0 + 1.1 * lumps);
  float ground = 0.35 * edge + 0.9 * lumps * smoothstep(1.0, 6.0, d);
  float h = mix(bank, ground, smoothstep(1.6, 8.0, d));
  h += smoothstep(0.8, 3.0, d) * (textureLod(uSnowNoise, vec2(x, s) / 11.0, 0.0).b - 0.5) * 0.42;
  h += smoothstep(6.0, 50.0, d) * (textureLod(uSnowNoise, vec2(x, s) / 120.0, 0.0).r - 0.5) * 9.0;
  h += mix(q.z, q.w, side) * clamp(d - 7.0, 0.0, 90.0);
  return mix(h, 0.06 * edge, snowTable(s, 2.0).z * (1.0 - smoothstep(15.0, 26.0, d)));
}
`;
