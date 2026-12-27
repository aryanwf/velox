import type { CarOffer, Figure, GameUi, ModeInfo, ResultsView, SessionView } from '../core/ui';
import type { GameContext } from '../core/types';
import { parseVehicleConfig, type VehicleConfig } from '../core/vehicleConfig';
import { createDashboard } from './dashboard';
import { COMBO_SECONDS, type Simulation } from './simulation';

const STORE = 'nsr-save';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface Save {
  bestScore: number;
  config: VehicleConfig;
}

function load(): Save {
  let raw: Record<string, unknown> = {};
  try {
    raw = (JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown> | null) ?? {};
  } catch {
    // A damaged save starts over.
  }
  const best = raw['bestScore'];
  return { bestScore: typeof best === 'number' && best > 0 ? best : 0, config: parseVehicleConfig(raw['config']) };
}

const FREE_RUN = 'free';

export interface Session extends GameUi {
  /** After each simulation step. */
  step(): void;
}

/** What UI sees and may ask for. Free run is the only mode so far; race modes, economy and upgrades fill in the rest. */
export function createSession(ctx: GameContext, sim: Simulation): Session {
  const save = load();
  const store = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify(save));
    } catch {
      // Private windows may refuse storage.
    }
  };

  const dashboard = createDashboard(() => sim.dynamics);
  const distance = { now: 0, of: null };
  const session: Mutable<SessionView> = {
    modeId: FREE_RUN, place: null, lap: null, distance, clock: null, scored: true, comboLeft: 0, damage: false, heat: null,
    dashboard: dashboard.view,
  };
  const best = (): Figure | null => (save.bestScore > 0 ? { label: 'Best score', value: save.bestScore, unit: 'points' } : null);
  const mode: Mutable<ModeInfo> = {
    id: FREE_RUN,
    name: 'Free run',
    summary: 'No finish line. Near misses build a combo.',
    best: best(),
  };
  const cars: CarOffer[] = [
    { model: 'h7', name: 'H7', summary: 'Yellow, weathered and quick to turn.', stats: [], price: null },
  ];
  const garage = { config: save.config, credits: null, cars, parts: [], upgrades: [] };
  const view = {
    modes: [mode],
    session: null as SessionView | null,
    results: null as ResultsView | null,
    garage,
  };

  let topSpeed = 0;
  let bestCombo = 0;

  const start = () => {
    sim.reset(ctx.params.seed);
    sim.mode = 'playing';
    topSpeed = bestCombo = 0;
    distance.now = session.comboLeft = 0;
    view.session = session;
    view.results = null;
    ctx.bus.emit('game:started', {});
  };

  return {
    view,
    step() {
      if (sim.mode !== 'playing' || !view.session) return;
      distance.now = sim.player.s;
      dashboard.update(sim.assists);
      session.comboLeft = Math.max(0, sim.comboTimer / COMBO_SECONDS);
      session.damage = sim.player.damage !== undefined;
      topSpeed = Math.max(topSpeed, sim.player.speed);
      bestCombo = Math.max(bestCombo, sim.combo);
    },
    actions: {
      start,
      restart: start,
      pause() {
        if (sim.mode === 'playing') sim.mode = 'paused';
      },
      resume() {
        if (sim.mode === 'paused') sim.mode = 'playing';
      },
      finish() {
        if (!view.session) return;
        const score = Math.floor(sim.score);
        const record = score > save.bestScore;
        if (record) {
          save.bestScore = score;
          mode.best = best();
          store();
        }
        view.results = {
          modeId: FREE_RUN,
          title: 'Run complete',
          place: null,
          headline: { label: 'Score', value: score, unit: 'points', record },
          figures: [
            { label: 'Distance', value: distance.now, unit: 'metres' },
            { label: 'Time', value: sim.time, unit: 'seconds' },
            { label: 'Top speed', value: topSpeed, unit: 'speed' },
            { label: 'Near misses', value: sim.nearMisses, unit: 'count' },
            { label: 'Best combo', value: bestCombo, unit: 'count' },
            { label: 'Crashes', value: sim.crashes, unit: 'count' },
          ],
          rewards: [],
        };
        view.session = null;
        sim.mode = 'menu';
      },
      quit() {
        view.session = view.results = null;
        sim.reset(ctx.params.seed);
        sim.mode = 'menu';
      },
      saveConfig(config) {
        save.config = garage.config = structuredClone(config);
        store();
      },
      buyCar: () => false,
      buyPart: () => false,
    },
  };
}
