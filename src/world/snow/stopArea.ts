import { Color, Vector3 } from 'three';
import { finishLine } from '../../core/finishLine';
import type { LightEmitter } from '../../core/lights';
import type { GameContext, ParkedVehicle } from '../../core/types';
import { TRAFFIC_SPECS } from '../../core/vehicleSpecs';
import type { SnowField } from './field';

/** Service vehicles on both sides of the last metres, noses to the road, as at the end of a real stage. */
export function planService(ctx: GameContext, field: SnowField): ParkedVehicle[] {
  const { track } = ctx;
  const rng = ctx.rng.fork('service');
  const types = ['van', 'van', 'suv', 'truck', 'van', 'suv'].map((name) => TRAFFIC_SPECS.findIndex((spec) => spec.name === name));
  const parked: ParkedVehicle[] = [];
  for (const side of [-1, 1]) {
    for (let s = track.length - 132; s < track.length - 20; s += rng.range(6, 13)) {
      const type = rng.pick(types);
      const { length, hoverHeight } = TRAFFIC_SPECS[type]!;
      const x = side * (track.halfWidth(s) + 9.6 + length / 2);
      // Traffic models sit lower by most of their clearance, as in the city.
      parked.push({ s, x, y: field.height(s, x) - hoverHeight * 0.7, yaw: side * (Math.PI / 2) + rng.range(-0.12, 0.12), type, variant: rng.next() });
    }
  }
  return parked;
}

/** At night: lamps in front of the finish arch and on the huts where the cars stop. */
export function createStopLights(ctx: GameContext, field: SnowField, night: number): (playerS: number) => void {
  if (night === 0) return () => {};
  const { track, space } = ctx;
  const finish = finishLine(track);
  const places = [
    // In front of the arch, so that they light the word on it.
    [finish - 4, -5.5, 5.4], [finish - 4, 5.5, 5.4],
    ...[-1, 1].map((side) => [track.length - 150, side * (track.halfWidth(track.length - 150) + 9.4), 4.3]),
  ] as [s: number, x: number, y: number][];
  const lamps = places.map(([s, x, y]): readonly [number, LightEmitter] => [
    s,
    ctx.lights.add({ kind: 'lamp', position: new Vector3(x, field.height(s, x) + y, 0), color: new Color(1, 0.86, 0.66), intensity: 70, range: 30, volumetric: 0.5, priority: 1, enabled: false }),
  ]);
  return (playerS) => {
    for (const [s, lamp] of lamps) {
      lamp.enabled = Math.abs(s - playerS) < 300;
      lamp.position.z = space.toZ(s);
    }
  };
}
