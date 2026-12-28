/** Online races as the game runs them: real simulations and sessions, through the real room, over the fake network. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { carState } from '../../src/core/carState';
import type { RaceSettings } from '../../src/core/online';
import { loadTrack } from '../../src/core/tracks';
import { stockCar } from '../../src/game/modes/online';
import { createOnline, storedRoom } from '../../src/net/online';
import { Browser, HOME, run, type Options } from './browser';
import { World, type Line } from './network';

const SETTINGS: RaceSettings = { track: 'copperyard', laps: 1, weather: 'storm', time: 'night', max: 8 };
const track = loadTrack(SETTINGS.track);

/** A room with these players in its lobby, every page loaded on the room's world. */
function lobby(net: World, options: readonly (Options & { name: string })[], settings = SETTINGS): Browser[] {
  const browsers = options.map(({ name, ...rest }, i) => new Browser(net, name, rest, i * 100_000));
  const [host, ...guests] = browsers as [Browser, ...Browser[]];
  host.online.create(host.name, host.car, settings);
  run(net, browsers, 1500);
  for (const guest of guests) {
    expect(guest.online.join(host.online.view.code!, guest.name, guest.car)).toBe(true);
    run(net, browsers, 200);
  }
  run(net, browsers, 3000);
  for (const browser of browsers) {
    expect(browser.online.view.problem).toBeNull();
    expect(browser.online.view.phase).toBe('lobby');
    expect(browser.online.view.room!.players).toHaveLength(browsers.length);
  }
  return browsers;
}

const two = (net: World, line?: Line) => lobby(net, [{ name: 'Ada', skill: 0.66, ...(line && { line }) }, { name: 'Bo', skill: 0.6, model: 'muscle', ...(line && { line }) }]);

/** Everybody ready, and on to the moment the countdown is on every screen. */
function ready(net: World, browsers: readonly Browser[], also?: (passed: number) => void): void {
  for (const { online } of browsers) online.ready(true);
  run(net, browsers, 1000, also);
  for (const { online } of browsers) expect(online.view.phase).toBe('countdown');
}

/** How often the room has found fault with a car's states, forgiven ones included while they stand. */
const strikes = (net: World, browser: Browser) => net.room.attachment(browser.plugs.at(-1)!.id)?.check?.strikes ?? 0;
const rivalOf = (viewer: Browser, of: Browser) => viewer.page.sim.rivals.find((r) => r.name === of.name)!;
const slotOf = (browser: Browser) => browser.online.view.slot!;
const gridOf = (browser: Browser) => browser.online.view.room!.players.find((p) => p.slot === slotOf(browser))!.grid;

/** Runs on until everybody has the results; returns when each crossed the line, in the net's time. */
function finish(net: World, browsers: readonly Browser[], also?: (passed: number) => void): Map<Browser, number> {
  const crossed = new Map<Browser, number>();
  for (let i = 0; i < 180 && browsers.some((b) => !b.page.session.view.results); i++) {
    run(net, browsers, 1000, (passed) => {
      for (const b of browsers) if (!crossed.has(b) && b.page.sim.player.s >= SETTINGS.laps * track.length) crossed.set(b, net.now);
      also?.(passed);
    });
  }
  return crossed;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('An online race', () => {
  it('follows the room’s car in the lobby, whatever the garage has', () => {
    const net = new World();
    const browsers = two(net);
    const [a, b] = browsers as [Browser, Browser];
    expect([a.page.session.model, b.page.session.model]).toEqual(['h7', 'muscle']);
    b.online.setCar('Bo', b.online.look('gt'));
    run(net, browsers, 1000);
    expect(b.page.session.model).toBe('gt');
    b.online.leave();
    expect(b.page.session.model).toBe('h7');
  });

  it('does not drive the car while the race menu is up', () => {
    const net = new World();
    const browsers = two(net);
    const [a] = browsers as [Browser, Browser];
    a.page.session.actions.handsOff!(true);
    // Only in a race: there is nothing to hold back in a lobby.
    expect(a.page.session.idle).toBe(false);
    ready(net, browsers);
    expect(a.page.session.idle).toBe(true);
    a.page.session.actions.handsOff!(false);
    expect(a.page.session.idle).toBe(false);
  });

  it('loads the room’s world, starts everybody at once, shows the others where they are and takes the room’s order', () => {
    const net = new World();
    const browsers = two(net, { delay: 40, jitter: 25 });
    const [a, b] = browsers as [Browser, Browser];
    // Once for the room's route and seed, then not again.
    expect(browsers.map((x) => x.loads)).toEqual([2, 2]);
    expect(a.page.world).toEqual(b.page.world);
    expect(a.page.world).toMatchObject({ track: 'copperyard', weather: 'storm', time: 'night', seed: a.online.view.room!.seed });
    // The others' cars are there before the countdown, unseen.
    expect(a.page.sim.rivals.map((r) => [r.kind, r.opacity, r.config.model])).toEqual([['remote', 0, 'muscle']]);
    expect(a.shown!.model).toBe('h7');
    expect(b.shown!.model).toBe('muscle');

    ready(net, browsers);
    for (const [viewer, other] of [[a, b], [b, a]] as const) {
      const slot = track.gridSlot(gridOf(other));
      expect(viewer.page.sim.held).toBe(true);
      expect(viewer.page.sim.player.s).toBe(track.gridSlot(gridOf(viewer)).s);
      expect(rivalOf(viewer, other)).toMatchObject({ s: slot.s, x: slot.x, opacity: 1 });
      expect(viewer.page.session.view.session!.startsIn).toBeGreaterThan(3);
    }

    const started = new Map<Browser, number>();
    /** Where each car really was, by the net's time. */
    const truth = new Map(browsers.map((x) => [x, [] as { at: number; s: number; x: number }[]]));
    const errors: number[] = [];
    const lags: number[] = [];
    const watch = () => {
      for (const browser of browsers) {
        const { sim } = browser.page;
        if (!sim.held && !started.has(browser)) started.set(browser, net.now);
        truth.get(browser)!.push({ at: net.now, s: sim.player.s, x: sim.player.x });
      }
      const since = net.now - (started.get(a) ?? Infinity);
      if (since < 3000 || since > 20_000) return;
      const shown = rivalOf(a, b);
      let best = { error: Infinity, lag: 0 };
      for (const past of truth.get(b)!.slice(-40)) {
        const error = Math.hypot(past.s - shown.s, past.x - shown.x);
        if (error < best.error) best = { error, lag: net.now - past.at };
      }
      errors.push(best.error);
      lags.push(best.lag);
    };
    run(net, browsers, 12_000, watch);
    expect(Math.abs(started.get(a)! - started.get(b)!)).toBeLessThan(60);
    errors.sort((x, y) => x - y);
    lags.sort((x, y) => x - y);
    // Within a frame's way of a position it really had, a little while ago.
    expect(errors[Math.floor(errors.length * 0.95)]).toBeLessThan(0.6);
    expect(lags[Math.floor(lags.length / 2)]).toBeGreaterThan(50);
    expect(lags[Math.floor(lags.length * 0.95)]).toBeLessThan(350);

    const hud = a.page.session.view.session!;
    const leading = a.page.sim.player.s > rivalOf(a, b).s;
    expect(hud.place).toEqual({ now: leading ? 1 : 2, of: 2 });
    expect(hud.order!.map((r) => [r.name, r.player, r.status])).toEqual(leading ? [['Ada', true, 'driving'], ['Bo', false, 'driving']] : [['Bo', false, 'driving'], ['Ada', true, 'driving']]);
    expect(hud.lap).toEqual({ now: 1, of: 1 });
    expect(hud.startsIn).toBe(0);
    expect(hud.clock!.seconds).toBeGreaterThan(5);
    expect(hud.clock!.seconds).toBeLessThan(12);
    const gap = leading ? hud.gap!.behind : hud.gap!.ahead;
    expect(gap).toBeGreaterThan(0);
    expect(leading ? hud.gap!.ahead : hud.gap!.behind).toBeNull();
    expect(hud.map!.markers.map((m) => m.kind)).toEqual(['player', 'rival']);
    // No pause, no way back, no replay.
    a.page.session.actions.pause();
    expect(a.page.sim.mode).toBe('playing');
    expect(a.page.session.rewinding(true)).toBe(false);
    a.page.session.actions.finish();
    a.page.session.actions.start('free');
    expect(a.page.session.view.session!.modeId).toBe('online');

    let waited = false;
    const crossed = finish(net, browsers, () => {
      // Over the line with the others still driving: the car goes on by itself, and the time stands.
      if (waited || a.page.session.view.session?.finished == null) return;
      waited = true;
      expect(a.page.sim.selfDrive).toBe(true);
      expect(a.page.session.view.session!.clock!.seconds).toBe(a.page.session.view.session!.finished);
    });
    expect(waited).toBe(true);
    const expected = [...browsers].sort((x, y) => crossed.get(x)! - crossed.get(y)!).map((x) => x.name);
    for (const browser of browsers) {
      const results = browser.page.session.view.results!;
      expect(results.standings!.map((r) => r.name)).toEqual(expected);
      expect(results.standings!.find((r) => r.player)!.name).toBe(browser.name);
      expect(results).toMatchObject({ modeId: 'online', replay: false, rewards: [] });
      expect(results.headline.label).toBe('Race time');
      // Room time from the start to the line, as the car drove it.
      expect(results.headline.value).toBeCloseTo((crossed.get(browser)! - started.get(browser)!) / 1000, 0);
    }

    // Again: back to the lobby, and the grid turned round.
    b.page.session.actions.restart();
    run(net, browsers, 1000);
    for (const browser of browsers) {
      expect(browser.online.view.phase).toBe('lobby');
      expect(browser.page.session.view.results).toBeNull();
      expect(browser.page.sim.mode).toBe('menu');
    }
    ready(net, browsers);
    expect(gridOf(a)).toBe(expected[0] === 'Ada' ? 1 : 0);
    expect(a.page.session.view.session!.finished).toBeNull();
    expect(browsers.map((x) => x.loads)).toEqual([2, 2]);
  });

  it('moves the others evenly however uneven the frames are', () => {
    const net = new World();
    const browsers = two(net, { delay: 30, jitter: 10 });
    const [a, b] = browsers as [Browser, Browser];
    ready(net, browsers);
    run(net, browsers, 8000);
    let seed = 1;
    const uneven = () => 4 + ((seed = (seed * 48_271) % 2_147_483_647) % 40);
    let last = rivalOf(a, b).s;
    let pace = b.page.sim.player.speed;
    const off: number[] = [];
    run(net, browsers, 10_000, (passed) => {
      const { s } = rivalOf(a, b);
      const { speed } = b.page.sim.player;
      // What it moved in this frame against what its speed, a moment ago or now, would have moved it.
      if (speed > 20 && Math.abs(speed - pace) < 4) off.push(Math.abs(((s - last) * 1000) / passed / speed - 1));
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
      pace += (speed - pace) * 0.05;
    }, uneven);
    off.sort((x, y) => x - y);
    expect(off.length).toBeGreaterThan(100);
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(0.08);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(0.3);
  });

  it('takes eight players from the grid to the same results', () => {
    const net = new World();
    const browsers = lobby(net, Array.from({ length: 8 }, (_, i) => ({ name: `p${i}`, skill: 0.72 - i * 0.03, line: { delay: 20 + i * 5, jitter: 10 } })));
    ready(net, browsers);
    expect(new Set(browsers.map((x) => x.page.sim.player.s)).size).toBe(8);
    for (const viewer of browsers) {
      expect(viewer.page.sim.rivals).toHaveLength(7);
      for (const other of browsers) if (other !== viewer) expect(rivalOf(viewer, other).s).toBe(other.page.sim.player.s);
    }
    run(net, browsers, 15_000);
    for (const viewer of browsers) {
      const hud = viewer.page.session.view.session!;
      expect(hud.order).toHaveLength(8);
      expect(hud.place!.of).toBe(8);
      for (const other of browsers) if (other !== viewer) expect(Math.abs(rivalOf(viewer, other).s - other.page.sim.player.s)).toBeLessThan(25);
    }
    const crossed = finish(net, browsers);
    const results = browsers[0]!.page.session.view.results!.standings!;
    for (const browser of browsers) expect(browser.page.session.view.results!.standings!.map((r) => r.name)).toEqual(results.map((r) => r.name));
    expect(results.every((r) => r.seconds !== null)).toBe(true);
    // The room's order is that of the crossings, but for cars over the line all but together.
    for (let i = 1; i < results.length; i++) {
      const [before, after] = [results[i - 1]!, results[i]!].map((r) => crossed.get(browsers.find((x) => x.name === r.name)!)!);
      expect(before! - after!).toBeLessThan(100);
    }
  }, 120_000);

  it('takes a page loaded anew in the middle of the race back to where its car was', () => {
    const net = new World();
    const browsers = two(net);
    const [a, b] = browsers as [Browser, Browser];
    ready(net, browsers);
    run(net, browsers, 15_000);
    const before = b.page.sim.player.s;
    b.unload();
    run(net, [a], 2000);
    expect(rivalOf(a, b).opacity).toBe(0);
    b.load();
    run(net, browsers, 1500);
    expect(b.online.view.phase).toBe('racing');
    expect(b.page.session.view.session!.modeId).toBe('online');
    expect(Math.abs(b.page.sim.player.s - before)).toBeLessThan(60);
    expect(b.page.sim.held).toBe(false);
    let faults = 0;
    run(net, browsers, 1500, () => (faults = Math.max(faults, strikes(net, b))));
    expect(rivalOf(a, b).opacity).toBeGreaterThan(0.5);
    finish(net, browsers, () => (faults = Math.max(faults, strikes(net, b))));
    expect(faults).toBe(0);
    expect(a.page.session.view.results!.standings!.every((r) => r.seconds !== null)).toBe(true);
    expect(a.online.view.room!.results!.map((r) => r.status)).toEqual(['finished', 'finished']);
  });

  it('drives on over a lost line and is still classified', () => {
    vi.useFakeTimers();
    const net = new World();
    const tick = (passed: number) => void vi.advanceTimersByTime(passed);
    const browsers = two(net);
    const [a, b] = browsers as [Browser, Browser];
    ready(net, browsers);
    run(net, browsers, 12_000, tick);
    const before = b.page.sim.player.s;
    const lines = b.plugs.length;
    b.plugs.at(-1)!.cut();
    run(net, browsers, 500, tick);
    expect(b.online.view.reconnecting).toBe(true);
    expect(b.online.view.phase).toBe('racing');
    let faults = 0;
    run(net, browsers, 4000, (passed) => {
      tick(passed);
      faults = Math.max(faults, strikes(net, b));
    });
    expect(b.plugs.length).toBe(lines + 1);
    expect(b.online.view.reconnecting).toBe(false);
    expect(b.loads).toBe(2);
    // The same run, not put back.
    expect(b.page.sim.player.s).toBeGreaterThan(before + 50);
    run(net, browsers, 1000, tick);
    expect(rivalOf(a, b).opacity).toBeGreaterThan(0.5);
    expect(Math.abs(rivalOf(a, b).s - b.page.sim.player.s)).toBeLessThan(25);
    finish(net, browsers, (passed) => {
      tick(passed);
      faults = Math.max(faults, strikes(net, b));
    });
    expect(faults).toBe(0);
    expect(a.online.view.room!.results!.map((r) => r.status)).toEqual(['finished', 'finished']);
  });

  it('lets a player leave: the others see the car go, and the leaver has the game as it was', () => {
    const net = new World();
    const browsers = two(net);
    const [a, b] = browsers as [Browser, Browser];
    ready(net, browsers);
    run(net, browsers, 10_000);
    const room = b.page.world;
    b.page.session.actions.quit();
    expect(b.online.view).toMatchObject({ code: null, phase: 'off', room: null, problem: null });
    expect(b.page.session.view.session).toBeNull();
    expect(b.page.sim.rivals).toHaveLength(0);
    expect(b.page.sim.mode).toBe('menu');
    expect(b.shown).toBeNull();
    // Back to the address from before the room, and nothing left behind that would take the seat again.
    expect(b.homes).toEqual(['/?track=boulevard']);
    b.load(room);
    expect(b.page.world.seed).toBe(HOME.seed);
    expect(b.online.view.phase).toBe('off');
    run(net, browsers, 3000);
    expect(rivalOf(a, b).opacity).toBe(0);
    const hud = a.page.session.view.session!;
    expect(hud.order!.map((r) => r.status)).toEqual(['driving', 'gone']);
    expect(hud.map!.markers.map((m) => m.kind)).toEqual(['player', 'gone']);
    expect(hud.gap).toEqual({ ahead: null, behind: null });
  });

  it('keeps a hidden page in the room: ready stays, and in a race its car stands', () => {
    vi.useFakeTimers();
    const net = new World();
    const browsers = two(net);
    const [a, b] = browsers as [Browser, Browser];
    b.online.ready(true);
    b.online.hidden(true);
    // No frames for the hidden page, only its timer.
    const tick = (passed: number) => void vi.advanceTimersByTime(passed);
    run(net, [a], 60_000, tick);
    expect(a.online.view.room!.players[1]).toMatchObject({ ready: true, online: true });
    b.online.hidden(false);
    a.online.ready(true);
    run(net, browsers, 14_000, tick);
    expect(b.page.sim.player.speed).toBeGreaterThan(10);
    b.online.hidden(true);
    const at = b.page.sim.player.s;
    run(net, [a], 6000, tick);
    expect(b.page.sim.player.speed).toBe(0);
    expect(b.page.sim.player.s).toBe(at);
    expect(rivalOf(a, b).opacity).toBeGreaterThan(0);
    expect(rivalOf(a, b).speed).toBe(0);
    expect(rivalOf(a, b).s).toBeCloseTo(at, 0);
    b.online.hidden(false);
    run(net, browsers, 3000, tick);
    expect(b.page.sim.player.s).toBeGreaterThan(at + 10);
  });

  it('drives the chosen car as sold in the player’s own paint, and leaves the career alone', () => {
    const save = JSON.stringify({
      version: 8, model: 'h7', credits: 1234, reputation: 5,
      cars: { h7: { owned: ['engine:race', 'tyres:wide'], fitted: { engine: 'race', tyres: 'wide' }, tuning: {} } },
    });
    const writes: string[] = [];
    vi.stubGlobal('localStorage', { getItem: () => save, setItem: (key: string) => void writes.push(key), removeItem: () => {} });
    const net = new World();
    // Neither of these cars is owned by anybody.
    const browsers = lobby(net, [{ name: 'Ada' }, { name: 'Bo', model: 'hyper' }]);
    const [a, b] = browsers as [Browser, Browser];
    const own = structuredClone(a.page.sim.dynamics.spec);
    expect(own).not.toEqual(stockCar('h7').spec);
    ready(net, browsers);
    expect(a.page.sim.dynamics.spec).toEqual(stockCar('h7').spec);
    expect(b.page.sim.dynamics.spec).toEqual(stockCar('hyper').spec);
    expect(a.page.session.model).toBe('h7');
    expect(b.page.session.model).toBe('hyper');
    expect(b.online.look('hyper').model).toBe('hyper');
    finish(net, browsers);
    expect(a.page.session.view.results).not.toBeNull();
    expect(a.page.session.view.garage.credits).toBe(1234);
    expect(a.page.session.view.reputation).toBe(5);
    a.online.leave();
    expect(a.page.sim.dynamics.spec).toEqual(own);
    expect(a.page.session.model).toBe('h7');
    expect(a.page.session.view.garage.config.model).toBe('h7');
    expect(writes).toEqual([]);
  });

  it('does not leave a page on the room’s route for good once the room has failed', () => {
    const net = new World();
    const browsers = two(net);
    const b = browsers[1]!;
    const room = b.page.world;
    // Somebody else takes the seat, and with it the room is over for this page.
    const { token } = storedRoom(b.storage())!;
    net.join({ kind: 'resume', token });
    run(net, browsers, 1000);
    expect(b.online.view).toMatchObject({ phase: 'off', problem: 'replaced' });
    // It stays where it is, so that a menu can say why.
    expect(b.homes).toEqual([]);
    b.unload();
    b.load(room);
    expect(b.homes).toEqual(['/?track=boulevard']);
    // Once: after that the player goes wherever they like.
    b.load(room);
    expect(b.homes).toEqual(['/?track=boulevard']);
  });

  it('leaves a player alone who has gone elsewhere after a room failed', () => {
    const net = new World();
    const browsers = two(net);
    const b = browsers[1]!;
    net.join({ kind: 'resume', token: storedRoom(b.storage())!.token });
    run(net, browsers, 1000);
    b.unload();
    b.load({ ...b.page.world, track: 'ringway' });
    expect(b.homes).toEqual([]);
  });

  it('gives no place to a car the room could not follow, and no podium to the last of two', () => {
    const net = new World();
    const browsers = two(net);
    const [a, b] = browsers as [Browser, Browser];
    ready(net, browsers);
    run(net, browsers, 8000);
    const list = (place: number) => [
      { slot: slotOf(b), name: 'Bo', place: 1, time: 60_000, status: 'finished' as const },
      { slot: slotOf(a), name: 'Ada', place, time: 61_000, status: 'finished' as const },
    ];
    a.page.session.online.results(list(2));
    expect(a.page.session.view.results).toMatchObject({ title: 'Race finished', place: { now: 2, of: 2 } });
    b.page.session.online.results(list(2));
    expect(b.page.session.view.results).toMatchObject({ title: 'You win', place: { now: 1, of: 2 } });
  });

  it('shows an unclassified player no place', () => {
    const net = new World();
    const browsers = two(net);
    const [a, b] = browsers as [Browser, Browser];
    ready(net, browsers);
    run(net, browsers, 8000);
    a.page.session.online.results([
      { slot: slotOf(b), name: 'Bo', place: 1, time: 60_000, status: 'finished' },
      { slot: slotOf(a), name: 'Ada', place: null, time: null, status: 'unclassified' },
    ]);
    const results = a.page.session.view.results!;
    expect(results).toMatchObject({ title: 'Not classified', place: null });
    expect(results.standings!.map((r) => r.place)).toEqual([1, null]);
  });

  it('says why when there is no room, and keeps nothing of it', () => {
    const net = new World();
    const lost = new Browser(net, 'x');
    let told = 0;
    lost.online.subscribe(() => told++);
    expect(lost.online.join('nonsense!', 'x', lost.car)).toBe(false);
    expect(lost.online.join('ABCDEF', 'x', lost.car)).toBe(true);
    run(net, [lost], 1000);
    expect(lost.online.view).toMatchObject({ phase: 'off', code: null, problem: 'no-room' });
    expect(told).toBeGreaterThan(0);
    expect(lost.loads).toBe(1);
    lost.online.leave();
    expect(lost.online.view.problem).toBeNull();
    expect(lost.homes).toEqual([]);
  });
});

describe('A link followed in a tab that has a seat', () => {
  const lobbyOfTwo = () => {
    const net = new World();
    const browsers = two(net);
    return { net, browsers, a: browsers[0]!, b: browsers[1]! };
  };

  it('gives the seat in the first room back when it is to another one, without loading another page first', () => {
    const { net, browsers, a, b } = lobbyOfTwo();
    const other = a.online.view.code === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ';
    b.follow(other);
    run(net, browsers, 3000);
    expect(a.online.view.room!.players.map((p) => p.name)).toEqual(['Ada']);
    expect([b.online.view.phase, b.online.view.problem]).toEqual(['off', null]);
    expect(storedRoom(b.storage())).toBeNull();
    // Leaving for the way home while the goodbye is on its way would cut the line.
    expect(b.homes).toEqual([]);
  });

  it.each([['the room it is in', (code: string) => code], ['no room at all', () => 'abc']])('keeps the seat when it is to %s, and goes to the room’s world', (_, link) => {
    const { net, browsers, a, b } = lobbyOfTwo();
    const before = [b.online.view.slot, b.page.world];
    b.follow(link(a.online.view.code!));
    run(net, browsers, 3000);
    expect([b.online.view.phase, b.online.view.problem]).toEqual(['lobby', null]);
    expect([b.online.view.slot, b.page.world]).toEqual(before);
    expect(a.online.view.room!.players.map((p) => p.online)).toEqual([true, true]);
  });

  it('keeps the seat when the game’s plain address is typed', () => {
    const { net, browsers, b } = lobbyOfTwo();
    b.unload();
    b.load(HOME);
    run(net, browsers, 3000);
    expect([b.online.view.phase, b.online.view.problem]).toEqual(['lobby', null]);
  });

  it('gives up on a world that does not come out as asked, instead of loading it for ever', () => {
    const net = new World();
    const a = new Browser(net, 'Ada');
    a.online.create('Ada', a.car, SETTINGS);
    run(net, [a], 1500);
    const b = new Browser(net, 'Bo', { stuck: true }, 100_000);
    b.online.join(a.online.view.code!, 'Bo', b.car);
    run(net, [a, b], 3000);
    expect(b.online.view.problem).toBe('world');
    expect(b.loads).toBe(2);
  });
});

describe('A racing frame', () => {
  it('sends the car without searching the players for oneself', () => {
    const net = new World();
    const clients = [net.host(), net.guest()];
    // Creeping on the grid place, which the room has nothing against.
    const frames = () => clients.forEach(({ session }) => {
      const me = session.me;
      session.frame(me && Object.assign(carState(), track.gridSlot(me.grid), { speed: 1 }));
    });
    net.run(2000, frames);
    for (const { session } of clients) session.setReady(true);
    net.run(7000, frames);
    const [host] = clients as [(typeof clients)[number]];
    expect(host.session.phase).toBe('racing');
    expect(host.session.me!.name).toBe('Ada');
    const find = vi.spyOn(host.session.room!.players as unknown[], 'find');
    const before = host.sent;
    net.run(1000, frames);
    expect(host.sent).toBeGreaterThan(before + 5);
    expect(find).not.toHaveBeenCalled();
  });
});

describe('Single player', () => {
  it('never opens a connection and is not touched by the room’s side', () => {
    const touched: string[] = [];
    const none = new Proxy({}, { get: (_, name) => () => void touched.push(String(name)) });
    const open = vi.fn();
    const online = createOnline(none as never, {
      world: HOME, address: '/', storage: { getItem: () => null, setItem: () => void touched.push('storage'), removeItem: () => {} },
      travel: () => void touched.push('travel'), home: () => void touched.push('home'), show: () => void touched.push('show'),
    }, { open });
    for (let at = 0; at < 1000; at += 16) online.frame(at, 0.5);
    online.hidden(true);
    online.hidden(false);
    online.unload();
    expect(online.view).toMatchObject({ phase: 'off', code: null, problem: null });
    expect(open).not.toHaveBeenCalled();
    expect(touched).toEqual([]);
  });

  it('drives a race the same with a controller framing it as without', () => {
    const sprint = (framed: boolean) => {
      const net = new World();
      const browser = new Browser(net, 'solo');
      const { sim, session, clock, online } = browser.page;
      session.actions.enter!({ modeId: 'race', eventId: 'boulevard-sprint', difficultyId: 'steady' } as Parameters<NonNullable<typeof session.actions.enter>>[0]);
      session.actions.launch!();
      for (let i = 0; i < 600; i++) {
        clock.advance(1 / 60);
        if (framed) online.frame(i * (1000 / 60), clock.alpha);
      }
      expect(browser.plugs).toHaveLength(0);
      return [sim.player, ...sim.rivals].map((v) => [v.s, v.x, v.speed]);
    };
    expect(sprint(true)).toEqual(sprint(false));
  });
});
