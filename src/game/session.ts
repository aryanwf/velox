import type { CarOffer, Figure, GameUi, ModeInfo, ResultsView, SessionView } from '../core/ui';
import type { GameContext } from '../core/types';
import { freeRun } from './modes/freeRun';
import type { Mutable, Outcome, Rules } from './modes/rules';
import { streetRace } from './modes/streetRace';
import { loadSave, storeSave } from './save';
import { COMBO_SECONDS, type Simulation } from './simulation';

export interface Session extends GameUi {
  /** After each simulation step. */
  step(dt: number): void;
  /** Distance of the finish line of the running mode. */
  readonly finish: number | null;
}

const blank = (modeId: string): Mutable<SessionView> => ({
  modeId, place: null, lap: null, distance: null, clock: null, scored: false, comboLeft: 0, damage: true, heat: null,
  startsIn: null, gap: null, delta: null, bust: null,
});

/** Runs the modes and keeps the view for UI: which run is on, what it tracks, how it ended. */
export function createSession(ctx: GameContext, sim: Simulation): Session {
  const save = loadSave();
  const modes: Rules[] = [streetRace(), freeRun()];

  const bestOf = ({ id, best }: Rules): Figure | null => {
    const value = save.bests[id];
    return value === undefined ? null : { label: best.label, value, unit: best.unit };
  };
  const infos = modes.map((m): Mutable<ModeInfo> => ({ id: m.id, name: m.name, summary: m.summary, best: bestOf(m) }));
  const cars: CarOffer[] = [
    { model: 'h7', name: 'H7', summary: 'Yellow, weathered and quick to turn.', stats: [], price: null },
  ];
  const garage = { config: save.config, credits: null, cars, parts: [], upgrades: [] };
  const view = {
    modes: infos,
    session: null as Mutable<SessionView> | null,
    results: null as ResultsView | null,
    garage,
  };

  let rules = modes[0]!;
  let topSpeed = 0;
  let bestCombo = 0;

  const show = () => {
    const { session } = view;
    if (!session) return;
    session.comboLeft = Math.max(0, sim.comboTimer / COMBO_SECONDS);
    rules.show(sim, session);
  };

  const start = (modeId: string) => {
    rules = modes.find((m) => m.id === modeId) ?? rules;
    rules.start(sim, ctx.params.seed);
    sim.mode = 'playing';
    topSpeed = bestCombo = 0;
    view.session = blank(rules.id);
    view.session.distance = { now: 0, of: rules.finish };
    view.results = null;
    show();
    ctx.bus.emit('game:started', {});
  };

  const end = (outcome: Outcome) => {
    const { id, best } = rules;
    const { value } = outcome.headline;
    const old = save.bests[id];
    const record = outcome.counts && value > 0 && (old === undefined || (best.better === 'higher' ? value > old : value < old));
    if (record) {
      save.bests[id] = value;
      infos.find((m) => m.id === id)!.best = bestOf(rules);
      storeSave(save);
    }
    const every: Figure[] = [
      { label: 'Distance', value: Math.max(0, sim.player.s), unit: 'metres' },
      { label: 'Time', value: sim.time, unit: 'seconds' },
      { label: 'Top speed', value: topSpeed, unit: 'speed' },
      { label: 'Near misses', value: sim.nearMisses, unit: 'count' },
      { label: 'Best combo', value: bestCombo, unit: 'count' },
      { label: 'Crashes', value: sim.crashes, unit: 'count' },
    ];
    const known = new Set([outcome.headline.label, ...outcome.figures.map((f) => f.label)]);
    view.results = {
      modeId: id,
      title: outcome.title,
      place: outcome.place,
      headline: { ...outcome.headline, record },
      figures: [...outcome.figures, ...every.filter((f) => !known.has(f.label))],
      rewards: [],
    };
    view.session = null;
    // The car drives itself behind the results.
    sim.mode = 'menu';
    sim.me.pilot.reset(sim.player.x);
  };

  return {
    view,
    get finish() {
      return view.session ? rules.finish : null;
    },
    step(dt) {
      if (sim.mode !== 'playing' || !view.session) return;
      view.session.distance = { now: Math.max(0, sim.player.s), of: rules.finish };
      topSpeed = Math.max(topSpeed, sim.player.speed);
      bestCombo = Math.max(bestCombo, sim.combo);
      show();
      const outcome = rules.step(sim, dt);
      if (outcome) end(outcome);
    },
    actions: {
      start,
      restart: () => start(rules.id),
      pause() {
        if (sim.mode === 'playing') sim.mode = 'paused';
      },
      resume() {
        if (sim.mode === 'paused') sim.mode = 'playing';
      },
      finish() {
        if (view.session) end(rules.stop(sim));
      },
      quit() {
        view.session = view.results = null;
        sim.reset(ctx.params.seed);
        sim.mode = 'menu';
      },
      saveConfig(config) {
        save.config = garage.config = structuredClone(config);
        storeSave(save);
      },
      buyCar: () => false,
      buyPart: () => false,
      buyUpgrade: () => false,
    },
  };
}
