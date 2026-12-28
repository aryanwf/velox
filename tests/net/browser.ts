/**
 * A player's browser without a browser, on the fake network: the real simulation, the game's session with its online
 * rules and the real controller, framed as main.ts frames them.
 */
import { EventBus } from '../../src/core/events';
import { FixedClock } from '../../src/core/loop';
import { defaultPreferences } from '../../src/core/preferences';
import { roadCondition } from '../../src/core/roadCondition';
import { Rng } from '../../src/core/rng';
import type { Weather } from '../../src/core/settings';
import { loadTrack } from '../../src/core/tracks';
import type { GameContext } from '../../src/core/types';
import { defaultVehicleConfig, type VehicleConfig, type VehicleModelId } from '../../src/core/vehicleConfig';
import { WetnessField } from '../../src/core/wetness';
import { neutral } from '../../src/game/controls';
import { createSession } from '../../src/game/session';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import { createOnline, storedRoom, type OnlineControl, type World as Place } from '../../src/net/online';
import { random, type Line, type Plug, type World } from './network';

/** Where every page starts before it knows of a room. */
export const HOME: Place = { track: 'boulevard', weather: 'rain', time: 'night', seed: 1 };

export interface Options {
  readonly line?: Line;
  readonly model?: VehicleModelId;
  /** Share of the grip the autopilot uses. */
  readonly skill?: number;
  /** A page that cannot be had in any world but the one it starts in. */
  readonly stuck?: boolean;
}

/** One load of the page. */
export interface Page {
  readonly sim: Simulation;
  readonly session: ReturnType<typeof createSession>;
  readonly online: OnlineControl;
  readonly world: Place;
  readonly clock: FixedClock;
}

export class Browser {
  page!: Page;
  /** Loads of the page, the first included. */
  loads = 0;
  /** The car last shown: null is the garage's own. */
  shown: VehicleConfig | null = null;
  readonly homes: string[] = [];
  readonly plugs: Plug[] = [];
  private readonly kept = new Map<string, string>();
  /** Ends the page's lines and whatever it may still try. */
  private gone = { yes: false };
  /** A trip that the page has asked for. */
  private pending: Place | null = null;

  constructor(
    private readonly net: World,
    readonly name: string,
    private readonly options: Options = {},
    private readonly offset = 0,
  ) {
    this.load(HOME);
  }

  get car(): VehicleConfig {
    const config = defaultVehicleConfig(this.options.model ?? 'h7');
    config.number = String(this.name.length + this.name.charCodeAt(this.name.length - 1) % 80);
    return config;
  }

  now = (): number => this.net.now + this.offset;

  get online() {
    return this.page.online;
  }

  /** A link `?room=CODE` opened in this tab: the page is left, and loaded on the game's own address. */
  follow(code: string): void {
    this.unload();
    this.load(HOME, code);
  }

  /** As the page is loaded anew: everything but the session's storage starts again. */
  load(world: Place = this.page.world, invited: string | null = null): void {
    const seat = storedRoom(this.storage());
    const at = { ...world, seed: seat?.world.seed ?? HOME.seed };
    const track = loadTrack(at.track);
    const bus = new EventBus();
    const wetness = new WetnessField(new Rng(at.seed).fork('wetness'));
    const road = new TrackSurface(track, (x, s) => wetness.puddleAt(x, s));
    const prepareRoad = () => (road.condition = roadCondition(track.map, at.weather as Weather));
    prepareRoad();
    const sim = new Simulation(at.seed, bus, road);
    const ctx = { track, bus, params: { seed: at.seed }, preferences: defaultPreferences() } as unknown as GameContext;
    const session = createSession(ctx, sim, prepareRoad);
    const life = (this.gone = { yes: false });
    const online = createOnline(session.online, {
      world: at,
      invited,
      address: `/?track=${at.track}`,
      storage: this.storage(),
      travel: (to) => (this.pending = this.options.stuck ? HOME : to),
      home: (address) => this.homes.push(address),
      show: (car) => (this.shown = car),
    }, {
      now: this.now,
      random: random(this.name.length + this.name.charCodeAt(0)),
      open: () => {
        // A timer of a page that has gone never gets to connect.
        if (life.yes) return { send: () => {}, close: () => {}, onMessage: null, onClose: null };
        const plug = this.net.open(this.options.line);
        this.plugs.push(plug);
        return plug.transport;
      },
    });
    const clock = new FixedClock((dt) => {
      sim.step(dt, neutral(), true);
      session.step(dt);
    });
    sim.me.pilot.style = { pace: 56, caution: 0.65, skill: this.options.skill ?? 0.62 };
    this.loads++;
    this.page = { sim, session, online, world: at, clock };
  }

  /** The page goes away, as for a reload: the line drops with it. */
  unload(): void {
    this.page.online.unload();
    this.gone.yes = true;
    this.plugs.at(-1)?.cut();
    // Whatever the old page still had going is over with it.
    this.page = { ...this.page, online: { ...this.page.online, frame: () => {} } };
  }

  /** One frame of the browser, `ms` after the last. */
  frame(ms: number): void {
    if (this.pending) {
      const to = this.pending;
      this.pending = null;
      this.unload();
      this.load(to);
      return;
    }
    this.page.clock.advance(ms / 1000);
    this.page.online.frame(this.now(), this.page.clock.alpha);
  }

  /** The page's sessionStorage, which outlives it. */
  storage() {
    return {
      getItem: (key: string) => this.kept.get(key) ?? null,
      setItem: (key: string, value: string) => void this.kept.set(key, value),
      removeItem: (key: string) => void this.kept.delete(key),
    };
  }
}

/** Lets `ms` pass for everybody. */
export function run(net: World, browsers: readonly Browser[], ms: number, also?: (passed: number) => void, step?: () => number): void {
  net.run(ms, (passed) => {
    for (const browser of browsers) browser.frame(passed);
    also?.(passed);
  }, step);
}
