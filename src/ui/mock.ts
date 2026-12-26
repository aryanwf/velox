import type { SimState } from '../core/types';
import type { UiView } from '../core/ui';

/**
 * Invented values for every part of the contract, so that a screen can be designed before its system exists.
 * ?mock=1, development builds only.
 */
/** The parts of the simulation that a short look at the HUD does not reach by itself. */
export function mockSim(sim: SimState): void {
  sim.player.damage = 0.7;
  sim.combo = Math.max(3, sim.combo);
}

export function mockView(real: UiView): UiView {
  const session = {
    place: { now: 3, of: 8 },
    lap: { now: 2, of: 3 },
    distance: { now: 4210, of: 9600 },
    clock: { seconds: 83.4, countdown: false },
    comboLeft: 0.7,
    damage: true,
    heat: 3,
  };
  return {
    get modes() {
      const more = (id: string, name: string, summary: string) => ({ id, name, summary, best: null });
      return [
        ...real.modes,
        more('race', 'Street race', 'Three laps against seven drivers.'),
        more('time', 'Time trial', 'Alone against the clock.'),
        more('pursuit', 'Pursuit', 'Stay ahead of the police for as long as you can.'),
      ];
    },
    get session() {
      return real.session && { ...real.session, ...session };
    },
    get results() {
      return real.results;
    },
    get garage() {
      return real.garage;
    },
  };
}
