import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { defaultPreferences } from '../../src/core/preferences';
import { loadTrack } from '../../src/core/tracks';
import { assistLevels, DEFAULT_ASSISTS, type AssistLevels } from '../../src/game/car/aids';
import { Car } from '../../src/game/car/car';
import { H7, MUSCLE } from '../../src/game/car/cars';
import type { GroundKind } from '../../src/game/car/ground';
import type { CarSpec } from '../../src/game/car/spec';
import { neutral, type Controls } from '../../src/game/controls';
import { drift } from '../../src/game/modes/drift';
import { Simulation } from '../../src/game/simulation';
import { pad, TrackSurface } from '../../src/game/surface';

/** As the player drives with the standard settings; DEFAULT_ASSISTS is what opponents and the autopilot use. */
const MINE = assistLevels(defaultPreferences().assists);

/** A warm car at a steady speed on an endless pad. */
function rig(kmh: number, assists: AssistLevels, { kind = 'asphalt' as GroundKind, spec = H7 as CarSpec } = {}) {
  const { player } = new Simulation(1, new EventBus());
  const target = kmh / 3.6;
  Object.assign(player, { speed: target, x: 0, s: 0, yaw: 0 });
  const car = new Car(player, spec);
  car.compound = kind === 'packedSnow' ? 'winter' : 'street';
  car.reset();
  for (const tyre of car.tyres) tyre.temperature = 70;
  const surface = pad(kind);
  const drive = (seconds: number, input: Partial<Controls>, each?: (t: number) => void) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
      const throttle = Math.min(1, Math.max(0, (target - player.speed) * 0.6 + 0.4));
      car.step(SIM_DT, { ...neutral(), throttle, ...input }, assists, surface);
      each?.((i + 1) * SIM_DT);
    }
  };
  drive(0.5, {});
  return { car, player, drive };
}

/** A full key from straight running: seconds to so many g, and the most reached. */
function turnIn(kmh: number, assists: AssistLevels, kind: GroundKind, g: number) {
  const { car, drive } = rig(kmh, assists, { kind });
  let at = Infinity;
  let most = 0;
  drive(2, { steer: 1 }, (t) => {
    const now = Math.abs(car.lateral) / 9.81;
    most = Math.max(most, now);
    if (now >= g) at = Math.min(at, t);
  });
  return { at, most };
}

/** Knocked into a spin, hands off: the widest the car gets to its path, radians, and what is left after a second and a half. */
function knocked(assists: AssistLevels, spec: CarSpec) {
  const { car, player, drive } = rig(110, assists, { spec });
  car.yawRate = 3.4;
  let widest = 0;
  drive(1.5, { throttle: 0.3 }, () => (widest = Math.max(widest, Math.abs(player.slip))));
  return { widest, left: Math.abs(player.slip) };
}

/** Where the car is and points after some driving. */
function path(assists: AssistLevels, kind: GroundKind, script: (drive: ReturnType<typeof rig>['drive']) => void) {
  const { player, drive } = rig(100, assists, { kind });
  script(drive);
  return [player.x, player.s, player.yaw];
}

describe('Steering with the standard aids', () => {
  it('is what a person has with the standard settings, and nobody else', () => {
    expect(MINE.quick).toBe(true);
    expect(DEFAULT_ASSISTS.quick).toBeUndefined();
  });

  it.each(['asphalt', 'wetAsphalt'] as const)('brings the full turn sooner and turns harder on %s', (kind) => {
    for (const kmh of [100, 150]) {
      // What the car could do at most before, nearly.
      const g = kind === 'asphalt' ? 0.89 : 0.82;
      const before = turnIn(kmh, DEFAULT_ASSISTS, kind, g);
      const now = turnIn(kmh, MINE, kind, g);
      expect(now.at).toBeLessThan(before.at - 0.05);
      expect(now.at).toBeLessThan(0.23);
      expect(now.most).toBeGreaterThan(before.most * 1.08);
    }
  });

  it('leaves the shortest taps as they were', () => {
    const tap = (assists: AssistLevels) => path(assists, 'asphalt', (drive) => (drive(0.05, { steer: 1 }), drive(2, {})));
    expect(tap(MINE)).toEqual(tap(DEFAULT_ASSISTS));
  });

  it.each([['h7', H7], ['muscle', MUSCLE]] as const)('catches a hard knock that spun the car wide before: %s', (_, spec) => {
    const before = knocked(DEFAULT_ASSISTS, spec);
    const now = knocked(MINE, spec);
    expect(before.widest).toBeGreaterThan(0.6);
    expect(now.widest).toBeLessThan(0.4);
    expect(now.left).toBeLessThan(0.02);
  });

  it('leaves a handbrake slide to the driver while it is held', () => {
    const slide = (assists: AssistLevels) =>
      path(assists, 'asphalt', (drive) => {
        drive(0.05, { steer: 1, handbrake: true });
        drive(1, { steer: 1, handbrake: true });
      });
    expect(slide(MINE)).toEqual(slide(DEFAULT_ASSISTS));
  });

  it('changes nothing on snow, or for who steers for themselves', () => {
    const bend = (assists: AssistLevels, kind: GroundKind) => path(assists, kind, (drive) => (drive(1.5, { steer: 1 }), drive(1, { steer: -1 })));
    expect(bend(MINE, 'packedSnow')).toEqual(bend(DEFAULT_ASSISTS, 'packedSnow'));
    for (const steering of ['simulation', 'normal'] as const) {
      expect(bend({ ...MINE, steering }, 'asphalt')).toEqual(bend({ ...DEFAULT_ASSISTS, steering }, 'asphalt'));
    }
  });
});

/** Where the player's car gets to on a track: a handbrake slide or not, then taps of the key the other way. */
function onTrack(trackId: string, assists: AssistLevels, { drifting = false, handbrake = false } = {}) {
  const track = loadTrack(trackId);
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  if (drifting) drift({ laps: 1 }).start(sim, { track, seed: 1, level: 0.5 });
  else sim.reset(1, { speed: 25, traffic: 0 });
  sim.assists = assists;
  sim.mode = 'playing';
  Object.assign(sim.player, { speed: 25 });
  const drive = (seconds: number, input: Partial<Controls>) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) sim.step(SIM_DT, { ...neutral(), throttle: 0.6, ...input }, false);
  };
  drive(0.7, { steer: 1, handbrake });
  for (let i = 0; i < 4; i++) {
    drive(0.15, { steer: -1 });
    drive(0.1, {});
  }
  return [sim.player.x, sim.player.s, sim.player.yaw];
}

describe('Where the quick help stays away', () => {
  it('is a drift event, where a tap the other way must not end the slide', () => {
    const run = (assists: AssistLevels) => onTrack('copperyard', assists, { drifting: true, handbrake: true });
    expect(run(MINE)).toEqual(run(DEFAULT_ASSISTS));
    // Outside the event it does.
    expect(onTrack('copperyard', MINE, { handbrake: true })).not.toEqual(onTrack('copperyard', DEFAULT_ASSISTS, { handbrake: true }));
  });

  it.each(['varnmoor', 'whitepine'])('is off the city streets: %s drives as before', (trackId) => {
    expect(onTrack(trackId, MINE)).toEqual(onTrack(trackId, DEFAULT_ASSISTS));
    expect(onTrack(trackId, MINE, { handbrake: true })).toEqual(onTrack(trackId, DEFAULT_ASSISTS, { handbrake: true }));
  });
});
