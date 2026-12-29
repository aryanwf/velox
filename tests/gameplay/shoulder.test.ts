import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { fenceAt, gritShare, overLine, shoulderSites, type ShoulderBox } from '../../src/core/motorway';
import { Track } from '../../src/core/track';
import { loadTrack, TRACKS } from '../../src/core/tracks';
import { TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { H7, HYPER } from '../../src/game/car/cars';
import { collideOn, type Body } from '../../src/game/contact';
import { neutral } from '../../src/game/controls';
import { Standing } from '../../src/game/shoulder';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

const track = loadTrack('varnmoor');
const sites = shoulderSites(track);
const OUTER = track.lanes(100)[3]!;
/** As far right as a startled lorry in the outer lane reaches. */
const LANE_REACH = OUTER + 0.9 + Math.max(...TRAFFIC_SPECS.map((v) => v.width)) / 2;
/** The longest stretch of bare shoulder without a ramp lane, long enough to reach any speed. */
const bare = sites.slice(1).reduce((best, next, i) => {
  for (let from = sites[i]!.to, s = from; s < next.from; s += 4) {
    if (track.line(s, 1) !== track.line(100, 1)) from = s + 4;
    else if (s - from > best.length) best = { from, length: s - from };
  }
  return best;
}, { from: 0, length: 0 });

function drive(x: number, s: number, speed: number, spec = HYPER) {
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  sim.fit({ spec, compound: 'street' });
  sim.reset(1, { s, x, speed, traffic: 0 });
  sim.mode = 'playing';
  const input = neutral();
  /** Flat out, holding a place across the road. */
  const hold = (seconds: number, at = x, each: () => void = () => {}) => {
    for (let i = 0; i < seconds / SIM_DT; i++) {
      input.across = Math.max(-2, Math.min(2, (at - sim.player.x) * 1.5));
      input.throttle = 1;
      sim.step(SIM_DT, input, false);
      each();
    }
  };
  return { sim, hold };
}

describe('The shoulder of the motorway', () => {
  it('has something on it now and then, at irregular distances and the same every time', () => {
    expect(sites.length).toBeGreaterThan(20);
    expect(sites.filter((s) => s.kind === 'works').length).toBeGreaterThan(3);
    const gaps = sites.slice(1).map((site, i) => site.from - sites[i]!.to);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(250);
    expect(new Set(gaps.map((g) => Math.round(g / 25))).size).toBeGreaterThan(8);
    expect(shoulderSites(new Track(TRACKS['varnmoor']!))).toEqual(sites);
    for (const id of ['boulevard', 'whitepine', 'copperyard']) expect(shoulderSites(loadTrack(id))).toEqual([]);
  });

  it('never reaches into a lane, and stands only where the shoulder is bare and the start is far', () => {
    const usual = track.edge(100, 1);
    for (const site of sites) {
      const wall = usual + track.runoff;
      expect(site.box.x - site.box.halfWidth).toBeGreaterThan(LANE_REACH);
      expect(site.box.x + site.box.halfWidth).toBeLessThanOrEqual(wall + 1e-9);
      const { vehicle } = site;
      const spec = TRAFFIC_SPECS[vehicle.type]!;
      const turned = Math.abs(Math.sin(vehicle.yaw)) * (spec.length / 2);
      expect(vehicle.x - spec.width / 2 - turned).toBeGreaterThan(LANE_REACH);
      for (const [s, x] of site.fence) {
        // The feet of the cones reach 0.21 m from the line.
        expect(x - 0.21).toBeGreaterThan(LANE_REACH);
        expect(fenceAt(site, s)).toBeCloseTo(x);
      }
      for (let s = site.from - 40; s <= site.to + 40; s += 4) expect(track.edge(s, 1)).toBeCloseTo(usual);
      expect(site.from).toBeGreaterThan(600);
      expect(site.to).toBeLessThan(track.length - 300);
    }
  });

  it('counts the grit from the solid lines, so that whoever clears the outer traffic is in it', () => {
    for (const lane of track.lanes(100)) expect(gritShare(track, 100, lane, 1.02)).toBe(0);
    // Past the narrowest traffic with the narrowest car, on either side of the road.
    expect(gritShare(track, 100, OUTER + 0.93 + 0.95, 0.93)).toBeGreaterThan(0.85);
    expect(gritShare(track, 100, track.lanes(100)[0]! - 0.93 - 0.95, 0.93)).toBeGreaterThan(0.85);
    expect(overLine(loadTrack('boulevard'), 100, 6, 1)).toBe(-Infinity);
    expect(gritShare(loadTrack('whitepine'), 100, 6, 1)).toBe(0);
  });

  it.each([
    // The outer shoulder, which has obstacles, holds less hard than the strip beside the median, which has none.
    [H7, 5.6, 130, 165], [HYPER, 5.6, 130, 165],
    [H7, -9, 95, 125], [HYPER, -9, 95, 125], [HYPER, -9.1, 95, 125], [HYPER, -9.2, 95, 125], [H7, -9.4, 95, 125], [HYPER, -9.4, 95, 125], [HYPER, -9.65, 95, 125],
  ] as const)('cannot be cruised at speed (%#)', (spec, x, least, most) => {
    const { sim, hold } = drive(x, bare.from + 5, 80, spec);
    hold(12);
    let fastest = 0;
    hold(3, x, () => (fastest = Math.max(fastest, sim.player.speed)));
    expect(fastest * 3.6).toBeLessThan(most);
    expect(fastest * 3.6).toBeGreaterThan(least);
    expect(Math.abs(sim.player.yaw)).toBeLessThan(0.1);
    expect(sim.crashes).toBe(0);
    // In a lane the same car has far more to give.
    const lane = drive(OUTER, bare.from + 5, 80, spec);
    lane.hold(15);
    expect(lane.sim.player.speed * 3.6).toBeGreaterThan(230);
  }, 60_000);

  it('does not spin a car that runs onto it at speed and brakes', () => {
    const { sim, hold } = drive(OUTER, bare.from + 5, 75);
    hold(1, 6.6);
    const input = { ...neutral(), brake: 1 };
    for (let i = 0; i < 2 / SIM_DT; i++) {
      sim.step(SIM_DT, input, false);
      expect(Math.abs(sim.player.yaw)).toBeLessThan(0.3);
    }
  });

  it.each([[HYPER, -9.4], [H7, -9.4], [HYPER, 7]] as const)('does not spin a car that turns onto it at 250 km/h and brakes (%#)', (spec, x) => {
    for (const brake of [0, 1]) {
      const { sim } = drive(x < 0 ? track.lanes(100)[0]! : OUTER, bare.from + 5, 250 / 3.6, spec);
      for (let i = 0; i < 4 / SIM_DT; i++) {
        const across = Math.max(-2.5, Math.min(2.5, (x - sim.player.x) * 1.5));
        sim.step(SIM_DT, { ...neutral(), across, throttle: 1 - brake, brake: i > 0.6 / SIM_DT ? brake : 0 }, false);
        expect(Math.abs(sim.player.yaw)).toBeLessThan(0.3);
      }
      expect(sim.crashes).toBe(0);
    }
  });

  it('costs little to whoever only touches a line', () => {
    for (const line of [-1, 1] as const) {
      const lane = track.lanes(100)[line < 0 ? 0 : 3]!;
      // A wheel over the line.
      const over = track.line(100, line) - line * (HYPER.halfWidth - 0.3);
      expect(gritShare(track, 100, lane, HYPER.halfWidth)).toBe(0);
      expect(gritShare(track, 100, over, HYPER.halfWidth)).toBeLessThan(0.15);
    }
  });

  it('earns nothing beside the lanes', () => {
    const { sim, hold } = drive(6.8, bare.from + 5, 40);
    hold(3);
    expect(sim.score).toBe(0);
    // A car in the outer lane, passed closely from the shoulder.
    const car = sim.street.add(0);
    car.type = 0;
    car.place(sim.player.s + 12, OUTER, 20);
    hold(2, 5.55);
    expect(sim.player.s).toBeGreaterThan(car.s);
    expect(sim.nearMisses).toBe(0);
    expect(sim.score).toBe(0);
    hold(3, OUTER);
    expect(sim.score).toBeGreaterThan(50);
  });

  const breakdown = sites.find((s) => s.kind === 'breakdown')!;
  const works = sites.find((s) => s.kind === 'works')!;

  it('stops whoever runs into a broken-down vehicle, and lets them go on with the reset key', () => {
    const { x } = breakdown.vehicle;
    const { sim, hold } = drive(x, breakdown.from - 60, 45);
    hold(3);
    expect(sim.crashes).toBe(1);
    expect(sim.player.damage).toBeGreaterThan(0.2);
    expect(sim.player.s).toBeLessThan(breakdown.from);
    sim.step(SIM_DT, { ...neutral(), recover: true }, false);
    expect(sim.player.x).toBeCloseTo(OUTER);
    hold(3, OUTER);
    expect(sim.player.s).toBeGreaterThan(breakdown.to);
  });

  it('is not made soft by what eases a hit from another car', () => {
    const hit = (soft: number, what: 'standing' | 'traffic') => {
      const { sim } = drive(0, breakdown.from - 100, 40);
      const car = sim.dynamics;
      const { vehicle, box } = breakdown;
      let other: Body = new Standing(breakdown);
      if (what === 'traffic') {
        const traffic = sim.street.add(0);
        traffic.type = vehicle.type;
        traffic.place(box.s, box.x, 0);
        other = traffic;
      }
      // Into its rear with one corner of the nose.
      sim.player.s = box.s - box.halfLength - car.halfLength + 0.2;
      sim.player.x = box.x - box.halfWidth - car.halfWidth + 0.5;
      car.soft = soft;
      expect(collideOn(track, car, other)!.impact).toBeGreaterThan(20);
      return { speed: car.speed, vx: car.vx, yawRate: car.yawRate, settling: car.settling };
    };
    expect(hit(1, 'standing')).toEqual(hit(0, 'standing'));
    const soft = hit(1, 'traffic');
    expect(Math.abs(soft.yawRate)).toBeLessThan(Math.abs(hit(0, 'traffic').yawRate));
    expect(soft.settling).toBeGreaterThan(0);
  });

  it('lets a car through the cones of the works, but not through the board or the vehicle behind them', () => {
    const [board, truck] = works.solid as [ShoulderBox, ShoulderBox];
    // Along the shoulder from before the works, and from between the two.
    for (const [from, at, speed, ahead] of [[works.from - 60, 7.3, 50, board], [board.s + 4, 7.4, 15, truck]] as const) {
      const { sim, hold } = drive(at, from, speed);
      hold(5, at, () => {
        for (const box of [board, truck]) {
          const along = Math.abs(track.wrap(sim.player.s) - box.s) - box.halfLength - sim.dynamics.halfLength;
          const across = Math.abs(sim.player.x - box.x) - box.halfWidth - sim.dynamics.halfWidth;
          expect(Math.max(along, across)).toBeGreaterThan(-0.75);
        }
      });
      expect(sim.crashes).toBeGreaterThan(0);
      expect(sim.player.s).toBeLessThan(ahead.s);
    }
  });

  it('lets an opponent who was thrown onto it get going again', () => {
    for (const site of [breakdown, works]) {
      const { sim } = drive(0, site.from - 200, 0);
      const rival = sim.addRival({ name: 'A', kind: 'racer', style: { pace: 45, caution: 0.7, skill: 0.6 } }, site.from - 6, 7.2, 0);
      for (let i = 0; i < 12 / SIM_DT; i++) sim.step(SIM_DT, neutral(), false);
      expect(rival.state.s).toBeGreaterThan(site.to);
    }
  });

  it('gets a patrol car that drives at a broken-down vehicle past it', () => {
    const { sim } = drive(0, breakdown.from + 60, 0);
    const rival = sim.addRival({ name: 'P', kind: 'police', style: { pace: 45, caution: 1, skill: 0.6 } }, breakdown.from - 40, breakdown.vehicle.x, 15);
    rival.racer.pilot.quarry = sim.dynamics;
    for (let i = 0; i < 15 / SIM_DT; i++) sim.step(SIM_DT, neutral(), false);
    expect(rival.state.s).toBeGreaterThan(breakdown.to);
  });
});
