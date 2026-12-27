import type { Assist, Assists } from '../core/preferences';
import type { SHIPPED } from '../core/ui';
import { choice, toggle, type Control } from './controls';
import type { MenuHost } from './screens';

type Shipped = typeof SHIPPED;

/** The driving aids that work today, easiest setting first. Shown in the settings and before a race, where `rewinds` says how many the level allows. */
export function assistControls(host: MenuHost, shipped: Shipped, changed: () => void = () => {}, rewinds: () => number | null | undefined = () => undefined): Control[] {
  const { assists } = host.preferences;
  const set = <A extends Assist>(name: A, value: Assists[A]) => {
    assists[name] = value;
    host.changed();
    changed();
  };
  const onOff = (name: 'abs' | 'traction' | 'stability', label: string, note: string) =>
    toggle(label, () => assists[name] === 'on', (on) => set(name, on ? 'on' : 'off'), note);
  const gearboxes = [
    ['automatic', 'Automatic'],
    ['manual', 'Manual'],
    ...(shipped.clutch ? [['clutch', 'Manual with clutch'] as const] : []),
  ] as const;

  return [
    ...(shipped.gearbox ? [choice('Gearbox', gearboxes, () => assists.gearbox, (v) => set('gearbox', v), 'Who changes gear.')] : []),
    ...(shipped.abs ? [onOff('abs', 'Anti-lock brakes', 'Keeps the wheels turning under hard braking.')] : []),
    ...(shipped.traction ? [onOff('traction', 'Traction control', 'Cuts the power when the driven wheels spin.')] : []),
    ...(shipped.stability ? [onOff('stability', 'Stability control', 'Brakes single wheels to stop a slide.')] : []),
    ...(shipped.steeringAssist
      ? [choice('Steering', [['assisted', 'Assisted'], ['normal', 'Normal'], ['simulation', 'Simulation']], () => assists.steering, (v) => set('steering', v), 'Assisted catches slides for you.')]
      : []),
    ...(shipped.brakingAssist
      ? [choice('Braking help', [['full', 'Brakes for you'], ['light', 'Helps a little'], ['off', 'Off']], () => assists.braking, (v) => set('braking', v), 'Slows the car for corners.')]
      : []),
    ...(shipped.racingLine
      ? [choice('Driving line', [['full', 'Whole track'], ['braking', 'Braking zones'], ['off', 'Off']], () => assists.line, (v) => set('line', v), 'Shows the fastest way on the road.')]
      : []),
    ...(shipped.damageLevel
      ? [choice('Damage', [['none', 'None'], ['looks', 'Looks only'], ['full', 'Affects the car']], () => assists.damage, (v) => set('damage', v), 'What a crash does to the car.')]
      : []),
    ...(shipped.rewind
      ? [choice('Rewind', [['off', 'Off'], ['on', 'On']], () => assists.rewind, (v) => set('rewind', v), 'Go back a few seconds after a mistake.', undefined, () => {
          const most = rewinds();
          return assists.rewind === 'off' || most === undefined ? '' : most === null ? 'As often as you like' : most === 0 ? 'Not on this level' : `${most} per race`;
        })]
      : []),
  ];
}
