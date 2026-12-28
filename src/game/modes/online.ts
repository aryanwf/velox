/**
 * A race of a room: the start comes from the room's clock, the others are placed from what arrives and touch nothing,
 * and the room decides the result. Nothing of it reaches the career.
 */
import { carState, readCar, type CarState } from '../../core/carState';
import type { OnlineRace, PlayerView, Result } from '../../core/online';
import type { Relative, Track } from '../../core/track';
import type { ResultsView, Runner } from '../../core/ui';
import type { VehicleConfig, VehicleModelId } from '../../core/vehicleConfig';
import { PLAYER_SPECS } from '../../core/vehicleSpecs';
import { carOf } from '../car/cars';
import { fit } from '../career/upgrades';
import type { PilotStyle } from '../pilot';
import type { Rival, Simulation } from '../simulation';
import { LapCounter } from './laps';
import type { Mutable, Rules } from './rules';

/** ms without a state after which a car is taken for gone. A standing car sends every 700 ms. */
export const SILENT = 2500;
/** Seconds in which a car fades away, or back in. */
const FADE = 0.8;
/** How much of a car is there while it overlaps the player's, and the metres at which that begins and ends. */
const SEE_THROUGH = 0.7;
const NEARLY = 0.8;
const CLEAR = 1.5;
/** Never drives: a car of another player is only ever placed. */
const STYLE: PilotStyle = { pace: 0, caution: 0, skill: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The car as it is sold, whatever has been done to it in the garage. */
export const stockCar = (model: VehicleModelId) => fit(carOf(model).spec, {});

/** Puts the car of another player on the road, on its place of the grid. */
export function addRemote(sim: Simulation, track: Track, { name, car, grid }: PlayerView, config: VehicleConfig = car): Rival {
  const slot = track.gridSlot(grid);
  const rival = sim.addRival({ name, kind: 'remote', style: STYLE, spec: stockCar(car.model).spec, config }, slot.s, slot.x, 0);
  rival.state.brake = 1;
  return rival;
}

/** Another player in the race: the car on the road and what has arrived of it. */
interface Other {
  readonly slot: number;
  readonly model: VehicleModelId;
  readonly rival: Rival;
  readonly arrived: CarState;
  /** 0 gone .. 1 there. */
  fade: number;
  close: boolean;
}

interface Row extends Mutable<Runner> {
  readonly slot: number;
  s: number;
  /** Seconds. */
  time: number;
}

const RANK: Record<Runner['status'], number> = { finished: 0, driving: 1, gone: 2 };
const ahead = (a: Row, b: Row) => RANK[a.status] - RANK[b.status] || (a.status === 'finished' ? a.time - b.time : b.s - a.s);

export interface OnlineRules extends Rules {
  /** As OnlineGame.frame. */
  frame(sim: Simulation, dt: number, alpha: number): void;
  /** As OnlineGame.own. */
  own(sim: Simulation, out: CarState, alpha: number): void;
  results(sim: Simulation, list: readonly Result[]): ResultsView;
}

export function onlineRules(race: OnlineRace, configOf: (player: PlayerView) => VehicleConfig): OnlineRules {
  let track!: Track;
  let distance = 0;
  let counter!: LapCounter;
  let others: Other[] = [];
  /** This player's race time, once over the line. */
  let finished: number | null = null;
  let ownModel: VehicleModelId = 'h7';
  let rows: Row[] = [];
  let mine!: Row;
  /** The running order, sorted in place. */
  let order: Row[] = [];
  const place = { now: 1, of: 1 };
  const lap = { now: 1, of: race.laps };
  const driven = { now: 0, of: 0 };
  const clock = { seconds: 0, countdown: false };
  const gap: { ahead: number | null; behind: number | null } = { ahead: null, behind: null };
  const me = { s: 0, x: 0 };
  const them = { s: 0, x: 0 };
  const seen: Relative = { ahead: 0, right: 0, turn: 0 };

  const write = ({ rival: { state }, arrived, model }: Other) => {
    const { wheels } = PLAYER_SPECS[model];
    state.s = state.prevS = arrived.s;
    state.x = state.prevX = arrived.x;
    state.yaw = state.prevYaw = arrived.yaw;
    state.speed = arrived.speed;
    state.steer = arrived.steer;
    state.throttle = arrived.throttle;
    state.brake = arrived.brake;
    state.roll = arrived.roll;
    state.pitch = arrived.pitch;
    state.bob = arrived.bob;
    state.gear = arrived.gear;
    state.handbrake = arrived.handbrake;
    state.reversing = arrived.reversing;
    state.damage = arrived.damage;
    for (let i = 0; i < 6; i++) state.hits![i] = arrived.hits[i]!;
    // The wheel turns less the faster the car goes. For the eye only.
    const angle = arrived.steer * carOf(model).spec.lock * clamp(1 - Math.abs(arrived.speed) / 50, 0.15, 0.85);
    for (let i = 0; i < 4; i++) {
      const wheel = state.wheels[i]!;
      wheel.slip = arrived.slip[i]!;
      wheel.steer = i < 2 ? angle : 0;
      wheel.spin = arrived.s / wheels[i]!.radius;
    }
  };

  /** Whether the two cars overlap, or nearly. */
  const overlaps = (other: Other): boolean => {
    them.s = other.rival.state.s;
    them.x = other.rival.state.x;
    // The short way round: whole laps apart is side by side.
    const laps = Math.round((them.s - me.s) / track.length);
    them.s -= laps * track.length;
    if (Math.abs(them.s - me.s) > 30) return false;
    track.relative(me, them, seen);
    const a = PLAYER_SPECS[ownModel];
    const b = PLAYER_SPECS[other.model];
    const margin = other.close ? CLEAR : NEARLY;
    const sin = Math.abs(Math.sin(other.rival.state.yaw));
    const cos = Math.abs(Math.cos(other.rival.state.yaw));
    return Math.abs(seen.ahead) < a.length / 2 + (b.length * cos + b.width * sin) / 2 + margin
      && Math.abs(seen.right) < a.width / 2 + (b.width * cos + b.length * sin) / 2 + margin;
  };

  const rank = (sim: Simulation) => {
    mine.s = sim.player.s;
    mine.status = finished === null ? 'driving' : 'finished';
    mine.time = finished ?? 0;
    for (let i = 0; i < others.length; i++) {
      const { slot, rival, fade } = others[i]!;
      const row = rows[i + 1]!;
      const who = race.player(slot);
      if (who?.finish != null) {
        row.status = 'finished';
        row.time = who.finish / 1000;
      } else row.status = who === null || who.out === 'left' || fade === 0 ? 'gone' : 'driving';
      row.s = rival.state.s;
    }
    // Few and nearly in order already: sorted where they stand, without anything new.
    for (let i = 1; i < order.length; i++) {
      const row = order[i]!;
      let j = i;
      for (; j > 0 && ahead(order[j - 1]!, row) > 0; j--) order[j] = order[j - 1]!;
      order[j] = row;
    }
  };

  return {
    best: { label: 'Race time', unit: 'seconds', better: 'lower' },
    finish: null,
    start(sim, { track: on, seed }) {
      track = on;
      distance = race.laps * track.length;
      const player = race.player(race.slot)!;
      ownModel = player.car.model;
      const at = race.you ?? track.gridSlot(player.grid);
      sim.fit(stockCar(ownModel));
      sim.reset(seed, { s: at.s, x: at.x, speed: 0, traffic: 0 });
      sim.held = race.startsIn() > 0;
      counter = new LapCounter(track);
      // A page that comes into the race late has these behind it already.
      while (counter.pass(sim.player.s) !== null);
      finished = null;
      others = race.drivers.filter((d) => d.slot !== race.slot).map((driver) => ({
        slot: driver.slot,
        model: driver.car.model,
        rival: addRemote(sim, track, driver, configOf(driver)),
        arrived: carState(),
        fade: driver.finish !== null || driver.out === 'left' ? 0 : 1,
        close: false,
      }));
      for (const other of others) other.rival.state.opacity = other.fade;
      mine = { slot: race.slot, name: player.name, player: true, status: 'driving', s: at.s, time: 0 };
      rows = [mine, ...others.map(({ slot }) => ({ slot, name: race.player(slot)!.name, player: false, status: 'driving' as const, s: 0, time: 0 }))];
      order = [...rows].sort((a, b) => race.player(a.slot)!.grid - race.player(b.slot)!.grid);
      place.of = rows.length;
      driven.of = distance;
    },
    step(sim) {
      const since = -race.startsIn();
      if (since >= 0) sim.held = false;
      while (counter.pass(sim.player.s) !== null);
      const counted = race.player(race.slot)?.finish;
      // The room's figure counts; until it has one, the car's own crossing.
      if (counted != null || (finished === null && since > 0 && sim.player.s >= distance)) {
        if (finished === null) {
          sim.selfDrive = true;
          sim.me.pilot.reset(sim.player.s, sim.player.x);
        }
        finished = counted != null ? counted / 1000 : since;
      }
      return null;
    },
    stop: () => ({ title: 'Retired', won: false, place: null, headline: { label: 'Distance', value: 0, unit: 'metres' }, counts: false, figures: [] }),
    show(sim, view) {
      const left = race.startsIn();
      const { player } = sim;
      rank(sim);
      place.now = order.indexOf(mine) + 1;
      lap.now = Math.min(race.laps, counter.laps + 1);
      driven.now = Math.max(0, player.s);
      clock.seconds = finished ?? Math.max(0, -left);
      view.place = place;
      view.startsIn = Math.max(0, left);
      view.distance = driven;
      view.lap = lap;
      view.clock = clock;
      view.order = order;
      view.finished = finished;
      view.wrongWay = left <= 0 && finished === null && Math.abs(player.yaw) > 1.9 && Math.abs(player.speed) > 3;
      const pace = Math.max(12, player.speed);
      gap.ahead = gap.behind = null;
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i]!;
        if (row.status !== 'driving' || finished !== null) continue;
        const apart = (row.s - player.s) / pace;
        if (apart > 0) gap.ahead = Math.min(gap.ahead ?? Infinity, apart);
        else gap.behind = Math.min(gap.behind ?? Infinity, -apart);
      }
      view.gap = gap;
    },
    frame(sim, dt, alpha) {
      const { player } = sim;
      me.s = player.prevS + (player.s - player.prevS) * alpha;
      me.x = player.prevX + (player.x - player.prevX) * alpha;
      const late = race.startsIn() < -SILENT / 1000;
      for (let i = 0; i < others.length; i++) {
        const other = others[i]!;
        const who = race.player(other.slot);
        const heard = race.car(other.slot, other.arrived);
        if (heard !== null) write(other);
        const silent = heard === null ? late : heard > SILENT;
        // A finished car sends so seldom that it would stutter.
        const here = who !== null && who.out !== 'left' && who.online && who.finish === null && !silent;
        other.fade = clamp(other.fade + (here ? dt : -dt) / FADE, 0, 1);
        other.close = other.fade > 0 && overlaps(other);
        other.rival.state.opacity = other.close ? other.fade * SEE_THROUGH : other.fade;
      }
    },
    own(sim, out, alpha) {
      const { player, dynamics } = sim;
      readCar(out, player, dynamics.vx, dynamics.yawRate, track);
      // Where it is drawn, which is when it was there.
      out.s = player.prevS + (player.s - player.prevS) * alpha;
      out.x = player.prevX + (player.x - player.prevX) * alpha;
      out.yaw = player.prevYaw + (player.yaw - player.prevYaw) * alpha;
    },
    results(sim, list) {
      const standings = list.map((result) => ({
        place: result.place,
        name: result.name,
        car: carOf(race.drivers.find((d) => d.slot === result.slot)?.car.model ?? 'h7').name,
        rating: null,
        player: result.slot === race.slot,
        seconds: result.time === null ? null : result.time / 1000,
        bestLap: null,
      }));
      const own = standings.find((s) => s.player);
      // The room gives no place to a car it could not follow.
      const at = own?.place ?? null;
      const seconds = own?.seconds ?? null;
      const podium = at !== null && at <= 3 && at < standings.length;
      return {
        modeId: 'online',
        title: at === null ? 'Not classified' : seconds === null ? 'Not finished' : at === 1 ? 'You win' : podium ? 'On the podium' : 'Race finished',
        place: at === null ? null : { now: at, of: standings.length },
        headline: seconds === null ? { label: 'Distance', value: Math.max(0, sim.player.s), unit: 'metres' } : { label: 'Race time', value: seconds, unit: 'seconds' },
        standings,
        figures: [],
        rewards: [],
        replay: false,
      };
    },
  };
}
