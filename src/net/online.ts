/**
 * A player's time in race rooms, from making or joining one to leaving it: keeps the RoomLink, drives Gameplay through
 * OnlineGame and offers a menu what it needs. A room on another route, weather or seed has the page loaded anew, and
 * the seat is taken up again from what was put by. Nothing is connected until somebody creates or joins.
 */
import { carState } from '../core/carState';
import { SIM_DT } from '../core/config';
import type { Online, OnlineGame, OnlineRace, OnlineView, PlayerView, Problem, RoomView } from '../core/online';
import type { VehicleConfig } from '../core/vehicleConfig';
import { RoomLink, type LinkOptions } from './link';
import { parseRoomCode } from './protocol';

/** What the simulation and the puddles are made of: everybody in a room needs the same. */
export interface World {
  readonly track: string;
  readonly weather: string;
  readonly time: string;
  readonly seed: number;
}

/** What the page around the game does for a room. */
export interface Page {
  readonly world: World;
  /** The room code of a link that this page was opened with, as it came. */
  readonly invited?: string | null;
  /** Path and query, for coming back after leaving. */
  readonly address: string;
  /** Keeps the seat across a reload; null where the browser stores nothing. */
  readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** Loads the page anew in another world. `seed` comes back through storedRoom(). */
  travel(world: World): void;
  home(address: string): void;
  /** Shows the player's car in these colours, or in the garage's own for null. */
  show(car: VehicleConfig | null): void;
}

interface Stored {
  readonly code: string;
  readonly token: string;
  readonly name: string;
  readonly car: VehicleConfig;
  /** The world this page is to be loaded in. */
  readonly world: World;
  /** The page was left to be loaded in that world. */
  readonly trip?: boolean;
  /** Where the player was before the first trip for a room. */
  readonly home: string | null;
  /** When the page was left, by Date.now(). */
  readonly left: number | null;
}

const STORE = 'nsr-room';
/** The way home from a room that failed: a page loaded anew on the room's address goes there. */
const WAY_BACK = 'nsr-room-home';
/** A page left longer ago than this has lost its seat. */
const KEPT = 90_000;
/** Between two frames of a hidden page, ms. Browsers may stretch it to a second. */
const HIDDEN = 250;

/** The seat that the page before this one had, or null. main.ts takes the seed of the world from it. */
export function storedRoom(storage: Page['storage'], now = Date.now()): Stored | null {
  try {
    const stored = JSON.parse(storage?.getItem(STORE) ?? 'null') as Stored | null;
    if (!stored?.token || (stored.left !== null && now - stored.left > KEPT)) return null;
    return stored;
  } catch {
    return null;
  }
}

const sameWorld = (a: World, b: World) => a.track === b.track && a.weather === b.weather && a.time === b.time && a.seed === b.seed;

export interface OnlineControl extends Online {
  /** Once per rendered frame: its timestamp on the clock of LinkOptions.now, and FrameInfo's alpha. */
  frame(at: number, alpha: number): void;
  hidden(hidden: boolean): void;
  /** The page is about to go. */
  unload(): void;
}

export function createOnline(game: OnlineGame, page: Page, options: LinkOptions = {}): OnlineControl {
  const now = options.now ?? (() => performance.now());
  const listeners = new Set<() => void>();
  let link: RoomLink | null = null;
  /** The room as last told: a link that is being got back has none. */
  let room: RoomView | null = null;
  let slot: number | null = null;
  let problem: Problem | null = null;
  let name = '';
  let car: VehicleConfig | null = null;
  let shown = '';
  /** True while the line was taken up from a stored seat, which may have been given away. */
  let resumed = false;
  let home: string | null = null;
  /** The world this page was asked to load in: one that did not come out as asked is not asked for twice. */
  let asked: World | null = null;
  let travelling = false;
  /** Start of the race that the game has, and whether it has had its results. */
  let raced: number | null = null;
  let resulted = false;
  let startsAt = 0;
  /** Frames until the car is shown once more: a garage still open at the countdown puts its own back as it closes. */
  let reshow = 0;
  let drawnAt = 0;
  let lastFrame: number | null = null;
  let hidden = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const own = carState();

  /** The phase as last told: the start signal comes with no message. */
  let told: OnlineView['phase'] = 'off';
  const tell = () => {
    told = view.phase;
    listeners.forEach((listener) => listener());
  };

  const put = (value: Stored | null) => {
    try {
      if (value) page.storage?.setItem(STORE, JSON.stringify(value));
      else page.storage?.removeItem(STORE);
    } catch {
      // Without storage a reload loses the seat.
    }
  };
  const wayBack = (value: { home: string; at: string } | null) => {
    try {
      if (value) page.storage?.setItem(WAY_BACK, JSON.stringify(value));
      else page.storage?.removeItem(WAY_BACK);
    } catch {
      // Without storage there is nothing to remember it by.
    }
  };
  const keep = (world: World, left: number | null = null) => {
    const token = link?.session.token ?? storedRoom(page.storage)?.token;
    if (!link || !token || !car) return;
    put({ code: link.code, token, name, car, world, trip: travelling, home, left });
    // The seat remembers the way home now.
    wayBack(null);
  };
  const worldOf = ({ settings, seed }: RoomView): World => ({ track: settings.track, weather: settings.weather, time: settings.time, seed });

  const background = () => {
    if (timer !== null) clearInterval(timer);
    timer = hidden && link ? setInterval(() => control.frame(now(), 1), HIDDEN) : null;
  };

  /** Lets go of the line and of what the game has of the room. */
  const drop = () => {
    if (link) {
      link.onChange = () => {};
      link.leave();
    }
    link = room = slot = car = null;
    raced = null;
    resulted = resumed = travelling = false;
    shown = '';
    put(null);
    background();
    game.end();
    page.show(null);
  };

  const fail = (why: Problem) => {
    drop();
    // The page stays for the menu to say why, but not for good: loaded anew, it is the player's own again.
    if (home !== null && home !== page.address) wayBack({ home, at: page.address });
    problem = why;
    tell();
  };

  const open = (next: RoomLink) => {
    link = next;
    next.onChange = () => {
      if (next === link) changed();
    };
    background();
  };

  const player = (of: number): PlayerView | null => {
    const players = room?.players;
    if (players) for (let i = 0; i < players.length; i++) if (players[i]!.slot === of) return players[i]!;
    return null;
  };

  const raceOf = (view: RoomView, me: number): OnlineRace => ({
    laps: view.settings.laps,
    slot: me,
    drivers: view.players,
    you: link!.session.you,
    startsIn() {
      const ms = link?.session.startsIn;
      if (ms != null) startsAt = now() + ms;
      return (startsAt - now()) / 1000;
    },
    player,
    car(of, out) {
      const session = link?.session;
      return session?.remote(of, out, drawnAt) ? session.silent(of) : null;
    },
    quit: () => control.leave(),
    rematch: () => control.rematch(),
  });

  function changed(): void {
    const current = link!;
    // The page is on its way out: the next one speaks for this player.
    if (travelling) return;
    if (current.problem) {
      // The seat was given away while the page was loading: in the lobby there may be another one.
      if (current.problem === 'token' && resumed && car) {
        resumed = false;
        return open(RoomLink.join(current.code, name, car, options));
      }
      return fail(current.problem);
    }
    const { session } = current;
    const me = session.me;
    if (!session.room || !me) return tell();
    room = session.room;
    slot = session.slot;
    car = me.car;
    const phase = session.phase;
    const world = worldOf(room);
    if (phase !== 'results' && !sameWorld(page.world, world)) {
      if (asked && sameWorld(asked, world)) return fail('world');
      travelling = true;
      home ??= page.address;
      keep(world);
      tell();
      return page.travel(world);
    }
    keep(page.world);
    const look = JSON.stringify(me.car);
    if (look !== shown && sameWorld(page.world, world)) {
      shown = look;
      page.show(me.car);
    }
    if (raced !== null && (phase === 'lobby' || (room.start !== raced && phase !== 'results'))) {
      game.end();
      raced = null;
      resulted = false;
    }
    if (phase === 'lobby') game.expect(room.players, slot!);
    else if ((phase === 'countdown' || phase === 'racing') && raced === null) {
      raced = room.start;
      reshow = 2;
      startsAt = now() + session.startsIn!;
      game.race(raceOf(room, slot!));
    } else if (phase === 'results' && raced === room.start && !resulted && room.results) {
      resulted = true;
      game.results(room.results);
    }
    tell();
  }

  const view: OnlineView = {
    get code() {
      return link?.code ?? null;
    },
    get phase() {
      if (!link) return 'off';
      const { phase } = link.session;
      if (phase !== 'joining' && phase !== 'closed') return phase;
      // While the line is being got back, the last thing known.
      if (!room) return 'joining';
      return room.phase === 'countdown' && raced !== null && now() >= startsAt ? 'racing' : room.phase;
    },
    get room() {
      return room;
    },
    get slot() {
      return slot;
    },
    get reconnecting() {
      return link?.reconnecting ?? false;
    },
    get roundTrip() {
      return link?.session.roundTrip ?? null;
    },
    get problem() {
      return problem;
    },
  };

  const enter = (next: () => RoomLink, as: string, look: VehicleConfig) => {
    drop();
    problem = null;
    name = as;
    car = look;
    open(next());
    tell();
  };

  const control: OnlineControl = {
    view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    create(as, look, settings) {
      enter(() => RoomLink.create(as, look, settings, options), as, look);
    },
    join(code, as, look) {
      const parsed = parseRoomCode(code);
      if (parsed) enter(() => RoomLink.join(parsed, as, look, options), as, look);
      return parsed !== null;
    },
    leave() {
      const back = home;
      drop();
      wayBack(null);
      problem = home = null;
      tell();
      if (back !== null) page.home(back);
    },
    ready(ready) {
      // Nobody is ready on the wrong road.
      if (room && !travelling && sameWorld(page.world, worldOf(room))) link?.session.setReady(ready);
    },
    setCar(as, look) {
      name = as;
      link?.session.setCar(as, look);
    },
    setSettings(settings) {
      link?.session.setSettings(settings);
    },
    rematch() {
      link?.session.rematch();
    },
    look: (model) => game.look(model),
    frame(at, alpha) {
      const dt = lastFrame === null ? 0 : Math.min(0.25, Math.max(0, (at - lastFrame) / 1000));
      lastFrame = at;
      if (!link || travelling) return;
      // The player's car is drawn one step behind the clock; the others are shown at the same moment.
      drawnAt = at - SIM_DT * 1000;
      if (reshow > 0 && --reshow === 0) page.show(car);
      if (raced !== null) game.frame(dt, alpha);
      link.session.frame(raced !== null && game.own(own, alpha) ? own : null, drawnAt);
      if (view.phase !== told) tell();
    },
    hidden(next) {
      hidden = next;
      if (hidden && raced !== null) game.halt();
      background();
    },
    unload() {
      keep(travelling && room ? worldOf(room) : page.world, Date.now());
    },
  };

  let stored = storedRoom(page.storage);
  const invited = page.invited ? parseRoomCode(page.invited) : null;
  if (stored && invited && invited !== stored.code) {
    // A link to another room: the first one gets its seat back. No way home from here, as loading another page would
    // cut the line before the goodbye is out.
    RoomLink.resume(stored.code, stored.token, options).leave();
    put(null);
    stored = null;
  }
  if (stored) {
    ({ name, car, home } = stored);
    // Only a trip that did not end where it should is given up: an address typed or followed here is taken there.
    asked = stored.trip ? stored.world : null;
    resumed = true;
    open(RoomLink.resume(stored.code, stored.token, options));
  } else {
    type Way = { home?: string; at?: string } | null;
    let way: Way = null;
    try {
      way = JSON.parse(page.storage?.getItem(WAY_BACK) ?? 'null') as Way;
    } catch {
      // Not ours to read.
    }
    if (way !== null) wayBack(null);
    // Only the same page again: a player who has gone somewhere else since stays there.
    if (way?.home && way.at === page.address) page.home(way.home);
  }
  return control;
}
