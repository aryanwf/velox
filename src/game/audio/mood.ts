import type { MusicTrackId } from '../../core/music';
import type { MapId } from '../../core/track';
import type { SimState } from '../../core/types';
import type { UiView } from '../../core/ui';
import { LAYERS, type Layer } from './score';

/** How the music follows what is going on: which track fits, and which of its layers play. */

export interface Moment {
  /** The mode of the run that is on, or whose results are shown; null in the menus. */
  run: string | null;
  map: MapId;
  /** Paused, in results or photo mode, or not yet started. */
  waiting: boolean;
  /** On the grid or counting down. */
  starting: boolean;
  kmh: number;
  /** Police attention, 0..5, and how close they are to an arrest, 0..1. */
  heat: number;
  bust: number;
  lastLap: boolean;
  /** The multiplier of an open drift combo, else 0. */
  combo: number;
}

/** Writes into `moment` what the game shows now. */
export function readMoment(moment: Moment, { mode, player }: SimState, { session, results, photo, replay }: UiView): void {
  moment.run = session?.modeId ?? results?.modeId ?? null;
  // A replay is driving to watch; the results themselves and their menus are calm.
  moment.waiting = mode === 'paused' || photo === true || (session === null && replay?.paused !== false);
  moment.starting = session !== null && (session.grid != null || (session.startsIn ?? 0) > 0);
  moment.kmh = Math.abs(player.speed) * 3.6;
  moment.heat = session?.heat ?? 0;
  moment.bust = session?.bust ?? 0;
  const lap = session?.lap;
  moment.lastLap = lap != null && lap.of > 1 && lap.now === lap.of;
  const drift = session?.drift;
  moment.combo = drift && drift.points >= 1 ? drift.times : 0;
}

export function fittingTrack({ run, map }: Moment): MusicTrackId {
  if (run === null) return 'warm-bay';
  if (run === 'pursuit') return 'searchlight';
  if (map === 'snow') return 'hoarfrost';
  return map === 'highway' ? 'fourth-lane' : 'sodium-rain';
}

/** What plays from each step of intensity on: waiting, standing or slow, rolling, fast. */
const FROM: Readonly<Record<Exclude<Layer, 'tension'>, number>> = { pad: 0, bass: 0, keys: 0, melody: 1, drums: 2, beat: 3 };
/** Speeds in km/h at which a step is reached, and the lower ones below which it is left again. */
const UP = [0, 0, 45, 125] as const;
const DOWN = [0, 0, 25, 95] as const;
/** Snow is slower. */
const SNOW = 0.7;
/** Seconds that more has to be called for before it comes, and less before something goes. */
const RISE = 0.4;
const HOLD = 4;
/** Seconds after the start signal in which the drums are in, however slow the car still is. */
const LAUNCH = 4;
/** A drift combo this many times over is something to lose. */
const COMBO = 3;

/** A value that rises soon and falls late. */
class Steady {
  value = 0;
  private waited = 0;

  to(target: number, dt: number): number {
    if (target === this.value) this.waited = 0;
    else if ((this.waited += dt) >= (target > this.value ? RISE : HOLD)) this.set(target);
    return this.value;
  }

  set(value: number): void {
    this.value = value;
    this.waited = 0;
  }
}

export class Mood {
  /** Volume of each of LAYERS, 0..1. Changed in place. */
  readonly levels: number[] = LAYERS.map(() => 0);
  private readonly pace = new Steady();
  private readonly tension = new Steady();
  private launch = 0;
  private waited = true;
  private starting = false;

  /** `restful` when the track is the one for the menus. */
  update(moment: Moment, dt: number, restful: boolean): readonly number[] {
    const { run, waiting, starting, kmh, heat, bust, lastLap, combo } = moment;
    const { pace, tension } = this;
    if (run === null) {
      pace.set(restful ? 3 : 2);
      tension.set(0);
      this.launch = 0;
    } else if (waiting || starting) {
      pace.set(0);
      tension.set(0);
      this.launch = 0;
    } else {
      const scale = moment.map === 'snow' ? SNOW : 1;
      let step = Math.max(1, pace.value);
      while (step < 3 && kmh >= UP[step + 1]! * scale) step++;
      while (step > 1 && kmh < DOWN[step]! * scale) step--;
      if (heat >= 1 || lastLap) step = Math.max(step, 2);
      // Police: more with every step of heat, and all of it when an arrest is near.
      let tight = heat >= 1 ? Math.min(1, 0.2 + 0.2 * Math.floor(heat)) : 0;
      if (bust > 0.05 || lastLap) tight = 1;
      else if (combo >= COMBO) tight = Math.max(tight, 0.6);
      if (this.starting) this.launch = LAUNCH;
      this.launch = Math.max(0, this.launch - dt);
      if (this.launch > 0) step = Math.max(step, 2);
      // Back from a pause or the menus, and at the start signal, there is nothing to wait for.
      if (this.waited) {
        pace.set(step);
        tension.set(tight);
      } else {
        pace.to(step, dt);
        tension.to(tight, dt);
      }
    }
    this.waited = run === null || waiting || starting;
    this.starting = starting && !waiting;
    for (let i = 0; i < LAYERS.length; i++) {
      const layer = LAYERS[i]!;
      this.levels[i] = layer === 'tension' ? tension.value : pace.value >= FROM[layer] ? 1 : 0;
    }
    return this.levels;
  }
}
