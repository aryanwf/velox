import { SIM_DT } from '../src/core/config';
import { EventBus } from '../src/core/events';
import { RoadSpace } from '../src/core/space';
import { loadTrack } from '../src/core/tracks';
import { lerpState, type FrameInfo } from '../src/core/types';
import { neutral } from '../src/game/controls';
import { pursuit } from '../src/game/modes/pursuit';
import { race } from '../src/game/modes/race';
import type { Rules } from '../src/game/modes/rules';
import { Rewind } from '../src/game/rewind';
import { Simulation } from '../src/game/simulation';
import { TrackSurface } from '../src/game/surface';

export type Part = 'race' | 'standing' | 'paused' | 'rewind' | 'jump' | 'second race' | 'pursuit';

export interface Moment {
  readonly frame: FrameInfo;
  readonly part: Part;
  /** Counts the frames of the whole drive. */
  readonly index: number;
}

/**
 * A long drive on the real simulation, frame by frame at 60 a second: a race with damage, a stop, a pause, a rewind, a
 * jump of more than the tyre tracks remember, a second race and a pursuit. The road is recentred as the game does it.
 */
export function longDrive(trackId = 'boulevard') {
  const track = loadTrack(trackId);
  const bus = new EventBus();
  const space = new RoadSpace(track);
  const sim = new Simulation(1, bus, new TrackSurface(track, () => 0));
  const rewind = new Rewind(sim);
  let rules: Rules;
  let time = 0;
  let index = 0;

  const start = (make: () => Rules) => {
    sim.reset(1);
    rules = make();
    rules.start(sim, { track, seed: 1, level: 0.5 });
    rules.launch?.();
    sim.mode = 'playing';
    rewind.clear();
    rewind.rules = rules.memory ?? null;
    bus.emit('game:reset', { seed: 1 });
  };

  const moment = (part: Part, alpha = 0.5): Moment => {
    time += 1 / 60;
    const dz = space.recentre(sim.player.s);
    if (dz !== 0) bus.emit('origin:shift', { dz });
    space.follow(lerpState(sim.player, alpha).s);
    return { frame: { time, dt: 1 / 60, alpha, sim }, part, index: index++ };
  };

  function* drive(seconds: number, part: Part, still = false): Generator<Moment> {
    for (let i = 0; i < seconds * 60; i++) {
      for (let step = 0; step < 2; step++) {
        rewind.record();
        sim.step(SIM_DT, neutral(), !still, still);
        if (!still) rules.step(sim, SIM_DT);
      }
      // Damage, on everybody, as it comes and as a new car ends it.
      if (i % 90 === 45) {
        const hurt = Math.min(1, ((index / 600) % 1.3));
        for (const [n, car] of sim.traffic.entries()) if (n % 4 === 0) car.damage = hurt;
        for (const car of [sim.player, ...sim.rivals]) car.hits?.fill(hurt);
      }
      yield moment(part, i % 3 === 0 ? 0.25 : 0.75);
    }
  }

  function* all(): Generator<Moment> {
    start(() => race({ metres: 5000, opponents: 5, traffic: 24 }));
    yield* drive(20, 'race');
    yield* drive(2, 'standing', true);
    sim.mode = 'paused';
    for (let i = 0; i < 90; i++) yield moment('paused');
    sim.mode = 'playing';
    yield* drive(8, 'race');
    for (let held = 0; !rewind.step(held < 120); held++) yield moment('rewind');
    yield* drive(6, 'race');
    const s = sim.player.s + 900;
    Object.assign(sim.player, { s, prevS: s });
    yield* drive(4, 'jump');
    // Other cars in the field than before.
    start(() => race({ metres: 3000, opponents: 7, traffic: 18, cars: ['hatch', 'muscle'] }));
    yield* drive(15, 'second race');
    start(pursuit);
    yield* drive(25, 'pursuit');
  }

  return { track, bus, space, sim, frames: all };
}
