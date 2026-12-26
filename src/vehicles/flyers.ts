import { BoxGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4 } from 'three';
import { LAYER } from '../core/stages';
import type { FrameInfo, GameContext } from '../core/types';

const COUNT = 10;
const SPAN = 400;

/** Scenery in the sky slot: position depends on time alone, and the game never sees it. */
export function createFlyers(ctx: GameContext): (frame: FrameInfo) => void {
  const rng = ctx.rng.fork('flyers');
  const { surfaces, scene } = ctx;
  const bodies = new InstancedMesh(new BoxGeometry(2, 1, 4), surfaces.standard({ color: 0x15181c, roughness: 0.7 }), COUNT);
  const lamps = new InstancedMesh(
    new BoxGeometry(1.7, 0.16, 0.1).translate(0, 0, 2.05),
    surfaces.standard({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 6 }, 'none'),
    COUNT,
  );
  const color = new Color();
  const flyers = Array.from({ length: COUNT }, (_, i) => {
    lamps.setColorAt(i, color.set(rng.chance(0.65) ? 0xff2a18 : 0xf4f0e4));
    return { x: rng.range(-6, 6), y: rng.range(30, 62), s: rng.range(0, SPAN), speed: rng.range(20, 34) };
  });
  for (const mesh of [bodies, lamps]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.layers.set(LAYER.DETAIL);
    scene.add(mesh);
  }
  const matrix = new Matrix4();

  return ({ time, sim }) => {
    flyers.forEach((f, i) => {
      const ahead = f.s + f.speed * time - sim.player.s;
      const s = sim.player.s + 40 + (ahead - Math.floor(ahead / SPAN) * SPAN);
      matrix.makeTranslation(f.x, f.y, ctx.space.toZ(s));
      bodies.setMatrixAt(i, matrix);
      lamps.setMatrixAt(i, matrix);
    });
    bodies.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = true;
  };
}
