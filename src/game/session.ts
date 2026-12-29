import { isWet, roadCondition, type RoadCondition } from '../core/roadCondition';
import type { MapId } from '../core/track';
import type { GameContext } from '../core/types';
import { RIDE_DROP, type VehicleModelId } from '../core/vehicleConfig';
import { SIM_DT } from '../core/config';
import { CAMERA_VIEWS, type Assists } from '../core/preferences';
import { TRACKS } from '../core/tracks';
import { PHOTO_RANGE, type EventInfo, type Figure, type GameUi, type MapMarker, type RaceSetup, type ResultsView, type SessionView, type UiView, type PhotoSettings } from '../core/ui';
import { bonusOf, gainOf, lockOf, mostHelp, reward } from './career/career';
import type { MusicControls } from './audio';
import { createGarage } from './career/garage';
import { createDashboard } from './dashboard';
import { DIFFICULTIES, EVENTS, MODES, TRACK_INFOS } from './events';
import { createOnlineGame, type GameOnline } from './online';
import type { Mutable, Outcome, Rules } from './modes/rules';
import { validGhost, type GhostStore } from './modes/timeTrial';
import { Recording, Replay } from './replay';
import { Rewind } from './rewind';
import { loadSave, saveNotice, storeSave } from './save';
import { saveFiles } from './saveFile';
import { COMBO_SECONDS, type Simulation } from './simulation';

const FREE_RUN = MODES[0].id;
const STANDARD = 'steady';
/** Those beside the road first, then the ones of the player. */
export const REPLAY_CAMERAS = ['roadside', ...CAMERA_VIEWS] as const;

const PHOTO_START: PhotoSettings = { distance: 6, lens: 38, tilt: 0 };

export interface Session extends GameUi {
  /** After each simulation step. */
  step(dt: number): void;
  /** Call before each simulation step with whether the player holds the key. True while the past is shown instead. */
  rewinding(wanted: boolean): boolean;
  /** Distance of the finish line of the running mode. */
  readonly finish: number | null;
  /** For the cameras of the replay: whether anybody drives through a place in it. */
  passes(s: number, x: number, room: number): boolean;
  /** Call before each simulation step. True while the last run is shown again instead. */
  replaying(dt: number): boolean;
  /** The camera of photo mode, as the interface has set it. */
  readonly photoCamera: { -readonly [K in keyof PhotoSettings]: PhotoSettings[K] };
  /** Whether the player has asked for a picture since the last call. */
  shot(): boolean;
  readonly online: GameOnline;
  /** The car on screen: that of the garage, or the one of a race room. */
  readonly model: VehicleModelId;
  /** How far the body of that car sits below its factory height, metres. */
  readonly drop: number;
  /** A menu is up in a race that goes on: the car is not to be driven. */
  readonly idle: boolean;
}

/** What is being driven: a mode on its own, or an event with a difficulty. */
interface Run {
  /** Under which the best result is saved. */
  readonly id: string;
  readonly modeId: string;
  readonly event: EventInfo | null;
  readonly level: number;
  readonly rules: Rules;
}

const DRY = '@dry';
/** Results in the dry are saved under a name of their own; without it they are from the wet, as all of them were once. Snow is snow. */
const surfaceOf = (map: MapId, road: RoadCondition): string => (map === 'snow' || isWet(road) ? '' : DRY);

/** Runs the modes and events and keeps the view for UI: what is on, what it tracks, how it ended. */
/** `prepareRoad` puts the chosen weather on the road, before each run. */
export function createSession(ctx: GameContext, sim: Simulation, prepareRoad: () => RoadCondition, music: MusicControls | null = null): Session {
  const save = loadSave();
  const { track } = ctx;
  let surface = surfaceOf(track.map, prepareRoad());

  /** On another map the standard weather is assumed. */
  const bestOf = (id: string, { best }: Rules, map: MapId = track.map): Figure | null => {
    const key = id + (map === track.map ? surface : surfaceOf(map, roadCondition(map, 'rain')));
    const value = save.bests[key];
    return value === undefined ? null : { label: best.better === 'lower' && save.older.includes(key) ? `${best.label}, on the old tyres` : best.label, value, unit: best.unit };
  };
  const modes = MODES.map(({ id, name, summary, rules }) => ({ id: id as string, name: name as string, summary: summary as string, best: bestOf(id, rules()) }));
  /** A result with the tyres of today takes the place of an older one. */
  const renew = (key: string) => void (save.older = save.older.filter((k) => k !== key));
  const ghosts: GhostStore = {
    load: (id) => validGhost(save.ghosts[id + surface], track),
    store(id, ghost) {
      // One that loading would throw away must not take the place of a good one.
      if (!validGhost(ghost, track)) return;
      save.ghosts[id + surface] = ghost;
      renew(EVENTS.find((e) => e.modeId === 'trial' && e.trackId === id)!.id + surface);
      storeSave(save);
    },
  };
  // Earlier versions could save laps that nobody drove. The best lap of a trial is always that of its ghost.
  for (const { id, modeId, trackId, rules } of EVENTS) {
    for (const on of ['', DRY]) {
      if (modeId === 'trial') {
        const ghost = validGhost(save.ghosts[trackId + on]);
        if (ghost) save.bests[id + on] = ghost.seconds;
        else {
          delete save.ghosts[trackId + on];
          delete save.bests[id + on];
        }
      } else if (trackId === track.id && save.bests[id + on]! < (rules(ghosts).least?.(track) ?? 0)) delete save.bests[id + on];
    }
  }
  const mapOf = (trackId: string) => TRACKS[trackId]!.map;
  const events = EVENTS.map((event): Mutable<EventInfo> => ({
    id: event.id, name: event.name, summary: event.summary, modeId: event.modeId, trackId: event.trackId, laps: event.laps, opponents: event.opponents,
    ratingLimit: event.limit ?? null, reward: event.reward, reputation: event.reputation, locked: lockOf(event, save), best: bestOf(event.id, event.rules(ghosts), mapOf(event.trackId)),
  }));
  const garage = createGarage(save, (car) => sim.fit(car), () => sim.mode === 'playing');
  sim.fit(garage.current());
  /** The easiest level until a race has been finished. A win then moves it up, never the player's results down. */
  const raced = EVENTS.some((e) => e.opponents > 0 && ['', DRY].some((on) => save.bests[e.id + on] !== undefined));
  const levelOf = (id: string | null) => DIFFICULTIES.findIndex((d) => d.id === id);
  if (levelOf(save.level) < 0) save.level = raced ? STANDARD : DIFFICULTIES[0]!.id;
  let photo = false;
  const photoCamera = { ...PHOTO_START };
  /** A picture is to be saved with the next frame. */
  let shutter = false;
  const view = {
    modes, events, tracks: TRACK_INFOS,
    /** `standard` marks the one to preselect. */
    get difficulties() {
      return DIFFICULTIES.map((d) => ({ ...d, standard: d.id === save.level }));
    },
    session: null as Mutable<SessionView> | null,
    results: null as ResultsView | null,
    garage: garage.view,
    photoCamera,
    music: music?.view ?? null,
    get photo() {
      return photo && sim.mode === 'paused';
    },
    get reputation() {
      return save.reputation;
    },
    get saveNotice() {
      return saveNotice();
    },
    get replay() {
      return replay.active ? { now: replay.now, of: recording.seconds, camera: REPLAY_CAMERAS[replayCamera]!, paused: replay.paused, speed: replay.speed } : null;
    },
  } satisfies UiView;

  const dashboard = createDashboard(() => sim.dynamics);
  const trackInfo = TRACK_INFOS.find((t) => t.id === track.id) ?? null;
  const markers: Mutable<MapMarker>[] = [];
  const rewind = new Rewind(sim);
  const recording = new Recording(sim);
  const replay = new Replay(sim, recording, (hit) => ctx.bus.emit('game:contact', hit), (knock) => ctx.bus.emit('game:cone', knock));
  ctx.bus.on('game:contact', (hit) => {
    if (!replay.active && view.session && !view.session.grid) recording.touch(hit);
  });
  ctx.bus.on('game:cone', (knock) => {
    if (!replay.active && view.session && !view.session.grid) recording.knock(knock);
  });
  let replayCamera = 0;
  const passed = new Map<number, boolean>();
  /** When the player last crashed or spun, in simulation time. */
  let troubled = -Infinity;
  /** Rewinds used in this run, and how many are allowed; null is as many as wanted. */
  let rewinds = 0;
  let allowed: number | null = null;
  let run: Run | null = null;
  let last: RaceSetup | null = null;
  let idle = false;
  /** The most help of each aid since the start signal: switching aids off before the line pays nothing. */
  let help: Assists | null = null;
  let topSpeed = 0;
  let bestCombo = 0;
  /** Drift combos banked so far, for the sound of the next one. */
  let banked = 0;

  const blank = (modeId: string): Mutable<SessionView> => ({
    modeId, place: null, lap: null, distance: null, clock: null, scored: false, comboLeft: 0, damage: true, heat: null,
    timing: null, grid: null, rewind: null, wrongWay: false, startsIn: null, gap: null, delta: null, bust: null,
    dashboard: dashboard.view, map: trackInfo && { track: trackInfo, markers },
  });

  const placeMarkers = () => {
    markers.length = 0;
    markers.push({ at: 0, kind: 'player' }, ...sim.rivals.map(({ kind }) => ({ at: 0, kind: kind === 'racer' || kind === 'remote' ? ('rival' as const) : kind })));
  };

  const show = () => {
    const { session } = view;
    if (!session || !run) return;
    session.distance = { now: Math.max(0, sim.player.s), of: null };
    session.comboLeft = Math.max(0, sim.comboTimer / COMBO_SECONDS);
    dashboard.update(sim.assists);
    run.rules.show(sim, session);
    // Patrol cars come and go.
    if (markers.length !== sim.rivals.length + 1) placeMarkers();
    const spot = (s: number) => track.wrap(Math.max(0, s)) / track.length;
    markers[0]!.at = spot(sim.player.s);
    sim.rivals.forEach((rival, i) => {
      const marker = markers[i + 1]!;
      marker.at = spot(rival.s);
      // A player who has gone leaves the map as well.
      if (rival.kind === 'remote') marker.kind = rival.opacity === 0 ? 'gone' : 'rival';
    });
  };

  const begin = (next: Run) => {
    run = next;
    replay.stop();
    rewind.clear();
    rewind.rules = ctx.preferences.assists.rewind === 'on' ? (next.rules.memory ?? null) : null;
    troubled = -Infinity;
    rewinds = 0;
    // Without opponents there is no level to choose, and the standard one applies.
    const level = next.event && next.event.opponents > 0 ? next.level : DIFFICULTIES.find((d) => d.id === STANDARD)!.level;
    allowed = next.event ? DIFFICULTIES.find((d) => d.level === level)!.rewinds : null;
    // First the road: the grid and the opponents' speeds are worked out for its grip.
    surface = surfaceOf(track.map, prepareRoad());
    next.rules.start(sim, { track, seed: ctx.params.seed, level: next.level });
    recording.clear();
    sim.mode = 'playing';
    help = null;
    topSpeed = bestCombo = banked = 0;
    placeMarkers();
    view.session = blank(next.modeId);
    const entrants = next.rules.entrants?.();
    const note = surface === '' && sim.dynamics.compound === 'slick' ? 'Semi-slicks grip less on a wet road.' : undefined;
    if (entrants && next.event) view.session.grid = { event: next.event, entrants, note };
    view.results = null;
    show();
    ctx.bus.emit('game:started', {});
  };

  const start = (modeId: string) => {
    // The room has the player: nothing else starts until it lets go.
    if (online.live) return;
    const mode = MODES.find((m) => m.id === modeId) ?? MODES[0];
    begin({ id: mode.id, modeId: mode.id, event: null, level: 0.5, rules: mode.rules() });
  };

  /** UI has loaded the route already. */
  const enter = (setup: RaceSetup) => {
    // The page was loaded for a room, whose race starts by itself.
    if (setup.modeId === 'online' || online.live) return;
    const { eventId, difficultyId } = setup;
    const event = events.find((e) => e.id === eventId && e.trackId === track.id);
    if (!event || event.locked !== null) return start(setup.modeId);
    last = setup;
    // The menu asks for a level only where there are opponents. The police take the one the player has reached.
    const wanted = event.opponents > 0 ? difficultyId : save.level;
    const level = (DIFFICULTIES.find((d) => d.id === wanted) ?? DIFFICULTIES.find((d) => d.id === STANDARD)!).level;
    begin({ id: event.id, modeId: event.modeId, event, level, rules: EVENTS.find((e) => e.id === eventId)!.rules(ghosts) });
  };

  /** `early` when the player ended the run: a new best is kept then, but nothing is paid. */
  const end = (outcome: Outcome, early = false) => {
    const { id, modeId, rules } = run!;
    const { value } = outcome.headline;
    const old = save.bests[id + surface];
    // Going back makes a run easier, not worth less; but its result is not compared with those driven in one go.
    const record = rewinds === 0 && outcome.counts && Number.isFinite(value) && value > 0 && (old === undefined || (rules.best.better === 'higher' ? value > old : value < old));
    if (record) {
      save.bests[id + surface] = value;
      renew(id + surface);
      const info = [...modes, ...events].find((m) => m.id === id);
      if (info) info.best = bestOf(id, rules);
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
    const def = run!.event ? EVENTS.find((e) => e.id === id) : undefined;
    // What counts is whether it was used. Modes that cannot go back pay nothing for that.
    const aids: Assists = { ...(help ?? ctx.preferences.assists), rewind: rules.memory && rewinds === 0 ? 'off' : 'on' };
    const paid = def && !early ? reward(save, def, outcome, record ? gainOf(value, old) : 0, sim.nearMisses, bonusOf(def.opponents > 0 ? (last?.difficultyId ?? null) : null, aids), track.map === 'city' && surface !== DRY) : [];
    let next: string | null = null;
    if (def && def.opponents > 0 && outcome.won) {
      const now = Math.max(levelOf(last?.difficultyId ?? null), 0);
      if (now >= levelOf(save.level) && now + 1 < DIFFICULTIES.length) {
        next = save.level = DIFFICULTIES[now + 1]!.id;
        storeSave(save);
      }
    }
    if (paid.length > 0) {
      storeSave(save);
      // More reputation opens more events.
      EVENTS.forEach((e, i) => (events[i]!.locked = lockOf(e, save)));
    }
    const race = outcome.standings !== undefined;
    const known = new Set([outcome.headline.label, ...outcome.figures.map((f) => f.label), ...(race ? ['Time', 'Best combo', 'Distance'] : [])]);
    view.results = {
      modeId,
      title: outcome.title,
      place: outcome.place,
      headline: { ...outcome.headline, record },
      rewinds,
      replay: recording.seconds > 0,
      figures: [...outcome.figures, ...every.filter((f) => !known.has(f.label))],
      rewards: paid,
      nextDifficulty: next,
      ...(outcome.standings ? { standings: outcome.standings } : {}),
    };
    view.session = null;
    // The car drives itself behind the results, and the others go on racing.
    sim.mode = 'menu';
    sim.held = false;
    sim.me.pilot.reset(sim.player.s, sim.player.x);
  };

  const clear = () => {
    replay.stop();
    view.session = view.results = null;
    sim.reset(ctx.params.seed);
    sim.mode = 'menu';
  };

  const online = createOnlineGame(sim, track, {
    saved: (model) => save.cars[model]?.config,
    busy: () => view.session !== null || view.results !== null,
    begin: (rules) => begin({ id: 'online', modeId: 'online', event: null, level: 1, rules }),
    over(results) {
      view.results = results;
      view.session = null;
      sim.mode = 'menu';
      sim.held = false;
      sim.me.pilot.reset(sim.player.s, sim.player.x);
    },
    clear() {
      // The garage's car again, with everything on it.
      sim.fit(garage.current());
      clear();
    },
  });

  const session: Session = {
    view,
    online,
    get model() {
      const { live } = online;
      return live?.player(live.slot)?.car.model ?? online.expected ?? garage.view.config.model;
    },
    get drop() {
      const { live } = online;
      const car = live?.player(live.slot)?.car ?? save.cars[session.model]?.config;
      return RIDE_DROP[car?.parts.ride ?? 'stock'];
    },
    get idle() {
      return idle && online.live !== null;
    },
    passes(s, x, room) {
      // Asked in every frame, and the answer never changes within a recording.
      const key = Math.round(s);
      let answer = passed.get(key);
      if (answer === undefined) passed.set(key, (answer = sim.standsAt(s, x) || recording.passes(s, x, room, (a, b) => (track.closed ? a - b - Math.round((a - b) / track.length) * track.length : a - b))));
      return answer;
    },
    replaying(dt) {
      if (!replay.active) return false;
      replay.step(dt);
      return true;
    },
    get finish() {
      return view.session && run ? run.rules.finish : null;
    },
    photoCamera,
    shot() {
      const taken = shutter;
      shutter = false;
      return taken;
    },
    rewinding(wanted) {
      const { session } = view;
      if (sim.mode !== 'playing' || !session || !rewind.rules) return false;
      const before = rewind.active;
      const left = allowed === null ? null : allowed - rewinds;
      const { time } = sim;
      const running = rewind.step(wanted && (before || left !== 0));
      if (before && running) recording.cut(Math.round((time - sim.time) / SIM_DT));
      if (!before && rewind.active) rewinds++;
      if (left === 0 && running) {
        session.rewind = null;
        return false;
      }
      // Whatever went wrong has been taken back, and the clock with it.
      if (before && running) troubled = -Infinity;
      if (sim.player.damageFlash > 0.3 || Math.abs(sim.player.yaw) > 1.5) troubled = sim.time;
      session.rewind = { left: allowed === null ? null : allowed - rewinds, suggested: running && sim.time - troubled < 2.5 && rewind.available > 2, active: !running };
      return !running;
    },
    step(dt) {
      if (sim.mode !== 'playing' || !view.session || !run) return;
      if (!view.session.grid) help = mostHelp(ctx.preferences.assists, help ?? ctx.preferences.assists);
      topSpeed = Math.max(topSpeed, sim.player.speed);
      bestCombo = Math.max(bestCombo, sim.combo);
      const outcome = run.rules.step(sim, dt);
      show();
      const { drift } = view.session;
      if (drift) {
        if (drift.banked > banked) ctx.bus.emit('game:banked', { times: drift.times });
        banked = drift.banked;
      }
      if (outcome) end(outcome);
      // An online race is driven once: no way back and no replay.
      else if (!view.session.grid && !online.live) {
        rewind.record();
        recording.record();
      }
    },
    actions: {
      start,
      enter,
      launch() {
        if (!view.session?.grid) return;
        view.session.grid = null;
        run!.rules.launch?.();
      },
      replay(on) {
        if (!on || !view.results || online.live) return replay.stop();
        replayCamera = 0;
        passed.clear();
        replay.start();
      },
      setReplay({ paused = replay.paused, speed = replay.speed }) {
        replay.paused = paused;
        if (speed > 0 && speed <= 4) replay.speed = speed;
      },
      nextReplayCamera() {
        replayCamera = (replayCamera + 1) % REPLAY_CAMERAS.length;
      },
      restart() {
        if (online.live) return view.results ? online.live.rematch() : undefined;
        if (!run) return start(FREE_RUN);
        if (!run.event || !last) return start(run.modeId);
        enter(last);
        // Trying again needs no second look at the grid.
        session.actions.launch!();
      },
      pause() {
        photo = false;
        // Online the world goes on whatever is opened. On the grid nothing runs yet, and a pause would outlast the start.
        if (sim.mode === 'playing' && !online.live && !view.session?.grid) sim.mode = 'paused';
      },
      photo(on) {
        photo = on;
        Object.assign(photoCamera, PHOTO_START);
      },
      setPhoto(change) {
        for (const name of ['distance', 'lens', 'tilt'] as const) {
          const value = change[name];
          const [least, most] = PHOTO_RANGE[name];
          if (value !== undefined && Number.isFinite(value)) photoCamera[name] = Math.min(most, Math.max(least, value));
        }
      },
      takePhoto() {
        shutter = view.photo;
      },
      handsOff(on) {
        idle = on;
      },
      resume() {
        photo = false;
        if (sim.mode === 'paused') sim.mode = 'playing';
      },
      finish() {
        if (view.session && run && !online.live) end(run.rules.stop(sim), true);
      },
      quit() {
        if (online.live) return online.live.quit();
        clear();
      },
      bonus({ eventId, difficultyId }) {
        const def = EVENTS.find((e) => e.id === eventId);
        const { assists } = ctx.preferences;
        // Without opponents their difficulty is worth nothing.
        return def ? bonusOf(def.opponents > 0 ? difficultyId : null, def.rules(ghosts).memory ? assists : { ...assists, rewind: 'on' }) : null;
      },
      ...(music ? { nextTrack: () => music.skip() } : {}),
      ...garage.actions,
      ...saveFiles(save, ctx.preferences),
    },
  };

  return session;
}
