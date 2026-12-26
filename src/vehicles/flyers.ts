import { Color, Matrix4, Vector3 } from 'three';
import { LAYER } from '../core/stages';
import type { FrameInfo, GameContext } from '../core/types';
import { TRAFFIC_MODELS } from './assets/traffic';
import { Fleet, type TrafficMaterials } from './trafficMaterial';

const COUNT = 10;
const SPAN = 400;
const PAINT = [0x15181c, 0x23272c, 0x2b3a45, 0x3a3f44, 0x3d1a16];
/** Loose lanes above the street: x and height. */
const LANES = [[-5, 33], [4.5, 38], [-1.5, 46], [6, 55]] as const;

/** Scenery in the sky slot: position depends on time alone, and the game never sees it. */
export function createFlyers(ctx: GameContext, materials: TrafficMaterials): (frame: FrameInfo) => void {
  const rng = ctx.rng.fork('flyers');
  const { parts, scale } = TRAFFIC_MODELS['flyers']!;
  const fleets = ['flyer_0', 'flyer_1', 'flyer_2'].map((name) => {
    const fleet = new Fleet(parts.get(name)!, materials.body, COUNT, scale);
    fleet.mesh.name = name;
    fleet.mesh.layers.set(LAYER.DETAIL_NO_REFLECT);
    ctx.scene.add(fleet.mesh);
    return fleet;
  });
  const flyers = Array.from({ length: COUNT }, (_, i) => {
    const lane = LANES[i % LANES.length]!;
    return {
      fleet: fleets[i % fleets.length]!,
      signal: rng.chance(0.65) ? (0 as const) : (4 as const),
      x: lane[0] + rng.range(-1, 1),
      y: lane[1] + rng.range(-2, 2),
      s: rng.range(0, SPAN),
      // One speed per lane, so nobody flies through the car in front.
      speed: 22 + (i % LANES.length) * 4,
      size: rng.range(1.1, 1.35),
      paint: new Color(rng.pick(PAINT)),
      seed: rng.next(),
      wear: 0.4,
      // Lamps at brake brightness: they are small, far away and have to read through the haze.
      brake: 1,
      damage: 0,
      lights: 1,
    };
  });
  const matrix = new Matrix4();
  const size = new Vector3();

  return ({ time, sim }) => {
    for (const fleet of fleets) fleet.begin();
    for (const f of flyers) {
      const ahead = f.s + f.speed * time - sim.player.s;
      const s = sim.player.s + 40 + (ahead - Math.floor(ahead / SPAN) * SPAN);
      const sway = Math.sin(time * 0.6 + f.seed * 20);
      matrix.makeRotationZ(sway * 0.03).scale(size.setScalar(f.size * scale));
      matrix.setPosition(f.x + sway * 0.4, f.y + 0.3 * Math.sin(time * 0.9 + f.seed * 9), ctx.space.toZ(s));
      f.fleet.add(matrix, f);
    }
    for (const fleet of fleets) fleet.end();
  };
}
