import type { Dashboard, TyreView } from '../core/ui';
import type { AssistLevels } from './car/aids';
import type { Car } from './car/car';
import { WORKING_HEAT } from './car/tyre';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The instruments of one car. The returned object stays the same and is updated in place. */
export function createDashboard(car: () => Car): { view: Dashboard; update(assists: AssistLevels): void } {
  const tyres: Mutable<TyreView>[] = [0, 1, 2, 3].map(() => ({ temperature: 0, ideal: WORKING_HEAT.street, wear: 0, slip: 0 }));
  const view: Mutable<Dashboard> = { rpm: 0, redline: 1, maxRpm: 1, shiftAt: 1, gear: 1, abs: null, traction: null, stability: null, tyres };
  return {
    view,
    update(assists) {
      const { aids, drivetrain, spec, state, tyres: real, compound } = car();
      const { redline } = spec.engine;
      view.rpm = state.rpm;
      view.redline = redline;
      view.maxRpm = Math.ceil((redline + 500) / 1000) * 1000;
      view.shiftAt = redline * 0.95;
      view.gear = drivetrain.gear;
      view.abs = assists.abs ? aids.absActive : null;
      view.traction = assists.traction ? aids.tractionActive : null;
      view.stability = assists.stability ? aids.stabilityActive : null;
      tyres.forEach((tyre, i) => {
        tyre.temperature = real[i]!.temperature;
        tyre.ideal = WORKING_HEAT[compound];
        tyre.wear = real[i]!.wear;
        tyre.slip = state.wheels[i]!.slip;
      });
    },
  };
}
