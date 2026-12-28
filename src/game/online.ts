/** Gameplay's side of a race room: the run of a race, and the others' cars before it. The room itself is main.ts's. */
import type { OnlineGame, OnlineRace, PlayerView } from '../core/online';
import type { Track } from '../core/track';
import type { ResultsView } from '../core/ui';
import { defaultVehicleConfig, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';
import { addRemote, onlineRules, type OnlineRules } from './modes/online';
import type { Simulation } from './simulation';

/** What it needs of the session, which runs modes and keeps the view. */
export interface OnlineHost {
  /** The look saved for a car in the garage, if it is owned. */
  saved(model: VehicleModelId): VehicleConfig | undefined;
  /** Whether a run or its results are on the screen. */
  busy(): boolean;
  begin(rules: OnlineRules): void;
  /** The run is over, with these results behind which the car drives itself. */
  over(results: ResultsView): void;
  /** Back to the title, with the car of the garage. */
  clear(): void;
}

export interface GameOnline extends OnlineGame {
  /** The race under way or just over, or null. */
  readonly live: OnlineRace | null;
  /** This player's car in a lobby: the one on screen, whatever the garage has. */
  readonly expected: VehicleModelId | null;
}

export function createOnlineGame(sim: Simulation, track: Track, host: OnlineHost): GameOnline {
  let live: OnlineRace | null = null;
  let rules: OnlineRules | null = null;
  let running = false;
  let expected = '';
  let mine: VehicleModelId | null = null;
  /** One object per car as long as its look stays, so that its lettering is not drawn again. */
  const configs = new Map<number, { text: string; config: VehicleConfig }>();
  const configOf = ({ slot, car }: PlayerView): VehicleConfig => {
    const text = JSON.stringify(car);
    let known = configs.get(slot);
    if (known?.text !== text) configs.set(slot, (known = { text, config: car }));
    return known.config;
  };
  const waiting = () => sim.field.filter((r) => r.state.kind === 'remote');

  return {
    get live() {
      return live;
    },
    get expected() {
      return mine;
    },
    look: (model) => structuredClone(host.saved(model) ?? defaultVehicleConfig(model)),
    expect(drivers, slot) {
      if (live || host.busy()) return;
      mine = drivers.find((d) => d.slot === slot)?.car.model ?? null;
      const others = drivers.filter((d) => d.slot !== slot);
      const wanted = JSON.stringify(others.map((d) => [d.slot, d.name, d.car]));
      if (wanted === expected && waiting().length === others.length) return;
      expected = wanted;
      waiting().forEach((rival) => sim.retire(rival));
      // Unseen: only so that their models and paints are on the graphics card before the countdown.
      for (const driver of others) addRemote(sim, track, driver, configOf(driver)).state.opacity = 0;
    },
    race(race) {
      live = race;
      running = true;
      expected = '';
      rules = onlineRules(race, configOf);
      host.begin(rules);
    },
    frame(dt, alpha) {
      if (live) rules!.frame(sim, dt, alpha);
    },
    own(out, alpha) {
      if (!running) return false;
      rules!.own(sim, out, alpha);
      return true;
    },
    halt() {
      if (running) sim.halt();
    },
    results(list) {
      if (!running) return;
      running = false;
      host.over(rules!.results(sim, list));
    },
    end() {
      expected = '';
      mine = null;
      if (!live) return waiting().forEach((rival) => sim.retire(rival));
      live = rules = null;
      running = false;
      host.clear();
    },
  };
}
