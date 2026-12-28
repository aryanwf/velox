import { Color, Vector4 } from 'three';
import type { Lamps, RivalState, TrafficCarState, VehicleState } from '../core/types';
import { FACTORY_HEAD } from '../core/vehicleConfig';
import { GLOWS, TRAFFIC_SPECS } from '../core/vehicleSpecs';
import type { VehicleBoxes } from './vehicleBoxes';

/** Vehicles whose lights fall on the road: the player and the nearest others. */
export const LIT_VEHICLES = 6;
/** Tail lamps as a share of full brake lights. */
const TAIL = 0.07;

/** The lamps of a wreck fail or stutter: too little to light the road, and its place is free for another car. */
const isWreck = (state: VehicleState): boolean => 'wrecked' in state && state.wrecked === true;

/** The light of factory headlamps on the road. */
const WHITE = new Color().setRGB(0.93, 0.97, 1);
const brightness = ({ r, g, b }: Color): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** What headlamps of a chosen colour throw: a third white, and as bright as the factory's, or night driving would suffer. */
export function beamColor(head: string, out: Color): Color {
  if (head === FACTORY_HEAD) return out.copy(WHITE);
  out.set(head).lerp(WHITE, 0.35);
  return out.multiplyScalar(brightness(WHITE) / Math.max(brightness(out), 0.05));
}

/** Only the player and opponents have colours of their own. */
const lampsOf = (state: VehicleState): Lamps | null => ('config' in state && (state as RivalState).kind !== 'police' ? (state as RivalState).config : null);

const TUNER = TRAFFIC_SPECS.findIndex(({ name }) => name === 'tuner');
const TRAFFIC_GLOWS = GLOWS.map((hex) => new Color(hex));
/** A tuned car in traffic lights the road in the colour of its tubes; the variant picks it, as in vehicles/traffic.ts. */
const underglowOf = (state: VehicleState): Color | null =>
  'type' in state && state.type === TUNER ? TRAFFIC_GLOWS[Math.floor((((state as TrafficCarState).variant * 61.7) % 1) * GLOWS.length)]! : null;

/** Headlight pools, underglow and the red glow behind each car, computed in the surface shaders. Real lights are too few for this. */
export class VehicleLights {
  /** x, z, sine and cosine of the yaw. */
  readonly place = Array.from({ length: LIT_VEHICLES }, () => new Vector4());
  /** Half width, half length, headlight and tail light strength. */
  readonly shine = Array.from({ length: LIT_VEHICLES }, () => new Vector4());
  /** Height of the road under it. */
  readonly ground = new Float32Array(LIT_VEHICLES);
  /** What the headlamps and the underglow throw, black for no underglow. */
  readonly head = Array.from({ length: LIT_VEHICLES }, () => new Color().copy(WHITE));
  readonly glow = Array.from({ length: LIT_VEHICLES }, () => new Color(0));
  private readonly order: number[] = [];
  /** The colours as last worked out, so that they are not read from text every frame. */
  private readonly shownHead: (string | undefined)[] = [];
  private readonly shownGlow: (string | undefined)[] = [];

  /** `player` is asked for here, since the player's state does not say what the car looks like. */
  update(boxes: VehicleBoxes, player: Lamps | null = null): void {
    const from = boxes.place[0]!;
    const { order } = this;
    order.length = 0;
    // Those just behind still matter: their beams reach past the player.
    for (let i = 1; i < boxes.count; i++) {
      const state = boxes.states[i];
      if (state && !isWreck(state) && boxes.place[i]!.y - from.y < 30) order.push(i);
    }
    const gap = (i: number) => Math.abs(boxes.place[i]!.y - from.y + 12);
    order.sort((a, b) => gap(a) - gap(b));
    // Tail lamps only tint the road; the brake lights are what one notices.
    const tail = (brake: number) => TAIL + (1 - TAIL) * brake * brake * (3 - 2 * brake);
    for (let slot = 0; slot < LIT_VEHICLES; slot++) {
      const i = slot === 0 ? 0 : (order[slot - 1] ?? -1);
      if (i < 0) {
        this.shine[slot]!.set(1, 2, 0, 0);
        continue;
      }
      const v = boxes.states[i]!;
      this.color(slot, i === 0 ? player : lampsOf(v));
      const { x, z } = boxes.size[i]!;
      // Fades out before a car gives up its slot.
      const near = i === 0 ? 1 : Math.min(1, Math.max(0, (90 - gap(i)) / 30));
      const under = i === 0 ? null : underglowOf(v);
      if (under) {
        this.glow[slot]!.copy(under).multiplyScalar(1.8 * near);
        this.shownGlow[slot] = undefined;
      }
      this.place[slot]!.copy(boxes.place[i]!);
      this.ground[slot] = boxes.groundY[i]!;
      this.shine[slot]!.set(x, z, (i === 0 ? 1 : 0.55) * near, tail(Math.min(1, Math.max(0, v.brake))) * near);
    }
  }

  private color(slot: number, lamps: Lamps | null): void {
    const head = lamps?.head ?? FACTORY_HEAD;
    const glow = lamps?.glow ?? '#000000';
    if (this.shownHead[slot] !== head) beamColor((this.shownHead[slot] = head), this.head[slot]!);
    if (this.shownGlow[slot] !== glow) this.glow[slot]!.set((this.shownGlow[slot] = glow));
  }
}
