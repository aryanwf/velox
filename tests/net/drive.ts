/** Cars driven by the game's own physics without a browser, recorded as the states a browser would send. */
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import type { VehicleModelId } from '../../src/core/vehicleConfig';
import { carOf } from '../../src/game/car/cars';
import { neutral } from '../../src/game/controls';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import { carState, copyState, readCar, type CarState } from '../../src/net/state';

export interface Drive {
  readonly track: string;
  /** Grid slot. */
  readonly slot?: number;
  readonly seconds: number;
  readonly car?: VehicleModelId;
  /** An erratic driver at the keys instead of the autopilot: full throttle, walls, slides and resets. */
  readonly erratic?: number;
  /** Autopilot: m/s on the straights and share of the grip. */
  readonly pace?: number;
  readonly skill?: number;
}

/** The car at every step of the simulation, from the start signal on. */
export function drive({ track: id, slot = 0, seconds, car = 'h7', erratic, pace = 56, skill = 0.62 }: Drive): CarState[] {
  const track = loadTrack(id);
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  sim.fit({ spec: carOf(car).spec, compound: 'street' });
  const grid = track.gridSlot(slot);
  sim.reset(1, { s: grid.s, x: grid.x, speed: 0, traffic: 0 });
  sim.mode = 'playing';
  sim.me.pilot.style = { pace, caution: 0.65, skill };
  const rng = new Rng(erratic ?? 0);
  const input = { ...neutral(), digital: false };
  let change = 0;
  const out: CarState[] = [];
  const record = () => {
    const state = carState();
    readCar(state, sim.player, sim.dynamics.vx, sim.dynamics.yawRate, track);
    out.push(state);
  };
  record();
  for (let i = 1; i <= seconds / SIM_DT; i++) {
    if (erratic !== undefined && i * SIM_DT >= change) {
      change = i * SIM_DT + rng.range(0.15, 0.8);
      input.steer = rng.chance(0.5) ? rng.range(-1, 1) : rng.range(-0.25, 0.25);
      input.throttle = rng.chance(0.85) ? 1 : 0;
      input.brake = rng.chance(0.1) ? 1 : 0;
      input.handbrake = rng.chance(0.05);
    }
    input.recover = erratic !== undefined && i % 960 === 0;
    sim.step(SIM_DT, input, erratic === undefined);
    record();
  }
  return out;
}

/** The recorded car `seconds` after the start, between two steps. A car past the end of its recording stands. */
export function at(trace: readonly CarState[], seconds: number, out: CarState): CarState {
  const step = Math.max(0, seconds) / SIM_DT;
  const i = Math.floor(step);
  if (i >= trace.length - 1) {
    copyState(trace[trace.length - 1]!, out);
    out.speed = out.lateral = out.yawRate = 0;
    return out;
  }
  const a = trace[i]!;
  const b = trace[i + 1]!;
  copyState(a, out);
  out.s += (b.s - a.s) * (step - i);
  out.x += (b.x - a.x) * (step - i);
  return out;
}

/** Seconds after the start at which the recording reaches `metres`. */
export function crossing(trace: readonly CarState[], metres: number): number {
  const i = trace.findIndex((state) => state.s >= metres);
  if (i <= 0) return Infinity;
  const a = trace[i - 1]!;
  return (i - 1 + (metres - a.s) / (trace[i]!.s - a.s)) * SIM_DT;
}
