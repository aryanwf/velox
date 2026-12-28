import { Box2, DataTexture, LinearFilter, RepeatWrapping, RGBAFormat, Vector2, type WebGLRenderer } from 'three';
import { lerpState, pictureStands, type FrameInfo, type GameContext, type VehicleSpec, type VehicleState, type WheelState } from '../core/types';
import { PLAYER_SPECS, TRAFFIC_SPECS } from '../core/vehicleSpecs';
import type { Ground, GroundSampler } from './ground';

/** Pixels across the road and along it, and the metres they cover. Along the road the picture repeats. */
const ACROSS = 512;
const ALONG = 512;
export const TRACKS_WIDTH = 20;
export const TRACKS_LENGTH = 128;
const ROW = TRACKS_LENGTH / ALONG;
const PIXEL = TRACKS_WIDTH / ACROSS;
/** Everything further ahead than this is wiped, because it still shows what lay there one length ago. */
const AHEAD = 90;
/** A car that moves further than this between two frames was placed there, not driven. */
const JUMP = 12;
/** Its tracks are then laid this far back, so that a single frozen frame shows them too. */
const LAID = 30;
/** Seconds until water has closed over a track again. */
const CLOSES = 9;
/** Rows are dried in this many turns, one per frame. */
const TURNS = 16;
/** Changed rows with up to this many unchanged ones between them are sent in one piece: a call costs as much as many rows. */
const BRIDGE = 16;

/** Sends `rows` rows from `first` on of `source`, which holds the same bytes as `target`, to the graphics card. */
export type SendRows = (source: DataTexture, target: DataTexture, first: number, rows: number) => void;

export function copyRows(renderer: WebGLRenderer): SendRows {
  const region = new Box2();
  const at = new Vector2();
  return (source, target, first, rows) => {
    // Not on the card, as on a map whose road shows no tracks: whatever first draws with it sends all of it.
    if (!renderer.properties.has(target)) return;
    region.min.set(0, first);
    region.max.set(source.image.width, first + rows);
    renderer.copyTextureToTexture(source, target, region, at.set(0, first));
  };
}

/** 0 for a rolling wheel, up to 1 for a sliding one, and less than 0 for one in the air. */
function slipOf(wheel: WheelState | undefined): number {
  if (!wheel) return 0;
  const load = Math.min(1, wheel.load);
  return load > 0.02 ? wheel.slip * load : -1;
}

/**
 * Where every car's tyres went, in road coordinates. Red is the depth pressed into snow, green the place across the
 * tyre, blue rubber left by sliding, alpha water pushed aside. Built by the Snow team; used by every map.
 */
export class TyreTracks {
  private readonly data = new Uint8Array(ACROSS * ALONG * 4);
  private readonly texture: DataTexture;
  /**
   * The same bytes again. Never bound to a material: three.js then takes it for data in memory and copies from there,
   * and it takes a block of rows at once, where DataTexture.updateRanges takes one row at a time.
   */
  private readonly source: DataTexture;
  /** 1 for each row whose bytes changed since it was sent. */
  private readonly changed = new Uint8Array(ALONG);
  /** 1 for each row that was written since it was wiped. All others are empty, and need no looking at. */
  private readonly written = new Uint8Array(ALONG);
  /** Last place of each wheel, by car: s and x, four times. */
  private readonly last = new Map<number, Float64Array>();
  private readonly ground: Ground = { snow: 0, water: 0, rubber: 0 };
  private wiped = Number.NaN;
  private turn = 0;

  constructor(
    ctx: GameContext,
    private readonly sample: GroundSampler,
    private readonly send: SendRows,
  ) {
    this.texture = new DataTexture(this.data, ACROSS, ALONG, RGBAFormat);
    this.texture.wrapT = RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    // Once, to make room for it. From then on only changed rows are sent.
    this.texture.needsUpdate = true;
    this.source = new DataTexture(this.data, ACROSS, ALONG, RGBAFormat);
    ctx.uniforms.uTyreTracks.value = this.texture;
  }

  update({ sim, alpha, dt }: FrameInfo, playerSpec: VehicleSpec): void {
    this.wipe(Math.floor((sim.player.s + AHEAD) / ROW));
    // Nothing dries in a paused game or a stopped replay, although their frames go on.
    this.dry(pictureStands(sim) ? 0 : Math.min(dt, 0.1));
    this.drive(-1, sim.player, playerSpec, alpha, (i) => slipOf(sim.player.wheels[i]));
    for (const car of sim.traffic) {
      const away = car.s - sim.player.s;
      // Traffic has no wheels of its own: only a full stop marks the road, and faintly, because its brakes never quite lock.
      if (away > -24 && away < AHEAD - 6) this.drive(car.id, car, TRAFFIC_SPECS[car.type]!, alpha, () => (car.brake > 0.9 ? 0.42 : 0));
      else this.last.delete(car.id);
    }
    for (const car of sim.rivals) {
      const away = car.s - sim.player.s;
      if (car.kind !== 'ghost' && car.opacity !== 0 && away > -24 && away < AHEAD - 6) this.drive(-2 - car.id, car, PLAYER_SPECS[car.config.model], alpha, (i) => slipOf(car.wheels[i]));
      else this.last.delete(-2 - car.id);
    }
    this.sendChanged();
  }

  private sendChanged(): void {
    const { changed } = this;
    for (let first = 0; first < ALONG; first++) {
      if (!changed[first]) continue;
      let end = first + 1;
      for (let row = end; row < ALONG && row - end <= BRIDGE; row++) if (changed[row]) end = row + 1;
      this.send(this.source, this.texture, first, end - first);
      changed.fill(0, first, end);
      first = end - 1;
    }
  }

  private wipe(row: number): void {
    let from = this.wiped + 1;
    // After a restart nothing in the picture is right any more.
    if (!(row >= this.wiped && row - this.wiped < ALONG)) {
      this.last.clear();
      from = row - ALONG + 1;
    }
    for (let r = from; r <= row; r++) {
      const row = wrap(r);
      if (!this.written[row]) continue;
      this.written[row] = 0;
      this.data.fill(0, row * ACROSS * 4, (row + 1) * ACROSS * 4);
      this.changed[row] = 1;
    }
    this.wiped = row;
  }

  private dry(dt: number): void {
    const less = Math.round((255 * TURNS * dt) / CLOSES);
    if (less <= 0) return;
    this.turn = (this.turn + 1) % TURNS;
    const { data } = this;
    const stripe = ALONG / TURNS;
    for (let row = this.turn * stripe; row < (this.turn + 1) * stripe; row++) {
      if (!this.written[row]) continue;
      const end = (row + 1) * ACROSS * 4;
      let wet = false;
      for (let o = row * ACROSS * 4 + 3; o < end; o += 4) {
        const water = data[o]!;
        if (water === 0) continue;
        data[o] = Math.max(0, water - less);
        wet = true;
      }
      if (wet) this.changed[row] = 1;
    }
  }

  /** `slipOf` returns 0 for a rolling wheel, up to 1 for a sliding one, and less than 0 for one in the air. */
  private drive(id: number, car: VehicleState, spec: VehicleSpec, alpha: number, slipOf: (wheel: number) => number): void {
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
      const placed = fresh || Math.abs(ws - last[i * 2]!) >= JUMP;
      const slip = slipOf(i);
      if (slip >= 0) {
        this.sample(ws, at, this.ground);
        const rubber = placed ? 0 : Math.min(1, Math.max(0, slip - 0.22) * 1.9) * this.ground.rubber;
        this.press(placed ? ws - LAID : last[i * 2]!, placed ? at : last[i * 2 + 1]!, ws, at, wheel.width, rubber);
      }
      last[i * 2] = ws;
      last[i * 2 + 1] = at;
    }
  }

  private press(s0: number, x0: number, s1: number, x1: number, width: number, rubber: number): void {
    const { snow, water } = this.ground;
    if (snow + water + rubber < 0.02) return;
    const from = Math.floor(Math.min(s0, s1) / ROW);
    const to = Math.floor(Math.max(s0, s1) / ROW);
    const half = Math.max(0.09, width / 2);
    for (let r = from; r <= to; r++) {
      const t = s1 === s0 ? 1 : Math.min(1, Math.max(0, ((r + 0.5) * ROW - s0) / (s1 - s0)));
      const x = x0 + (x1 - x0) * t;
      const first = Math.max(0, Math.floor((x - half + TRACKS_WIDTH / 2) / PIXEL));
      const end = Math.min(ACROSS - 1, Math.ceil((x + half + TRACKS_WIDTH / 2) / PIXEL));
      const row = wrap(r) * ACROSS;
      let changed = false;
      const { data } = this;
      for (let p = first; p <= end; p++) {
        const u = ((p + 0.5) * PIXEL - TRACKS_WIDTH / 2 - x) / half;
        const tyre = 255 * Math.min(1, Math.max(0, (1.15 - Math.abs(u)) * 4));
        const o = (row + p) * 4;
        const depth = Math.round(tyre * snow);
        if (depth > 0 && depth >= data[o]!) {
          const across = Math.round(255 * Math.min(1, Math.max(0, u * 0.5 + 0.5)));
          if (depth !== data[o] || across !== data[o + 1]) {
            data[o] = depth;
            data[o + 1] = across;
            changed = true;
          }
        }
        const blue = Math.round(tyre * rubber);
        if (blue > data[o + 2]!) {
          data[o + 2] = blue;
          changed = true;
        }
        const aside = Math.round(tyre * water);
        if (aside > data[o + 3]!) {
          data[o + 3] = aside;
          changed = true;
        }
      }
      if (changed) this.changed[wrap(r)] = this.written[wrap(r)] = 1;
    }
  }
}

/** Rows are counted along s, the picture along z, which runs the other way: see nsrTracks() in surfaces.ts. */
const wrap = (row: number): number => ((row % ALONG) + ALONG) % ALONG;
