import { CanvasTexture, Color, InstancedMesh, Matrix4, PlaneGeometry, SRGBColorSpace, type Material } from 'three';
import type { Track } from '../../core/track';
import { lerpState, type GameContext, type SimState } from '../../core/types';
import { LAYER } from '../../core/stages';
import type { HighwayUniforms } from './glsl';

/** Outline of a gantry: one post on the verge and an arm over the four lanes, so that little of the view is lost. */
export const CAMERA = { post: 1.9, arm: 6.9, housing: 6.42 } as const;
/** Slower cars than this pass without a flash, m/s. */
const LIMIT = 36;
/** Metres past the line within which a flash can still be seen to burn. */
const AFTERGLOW = 45;

/** Two flashes, the second a little weaker. `t` is in seconds since the car crossed the line. */
export function flashAt(t: number): number {
  if (t < 0) return 0;
  const burst = (at: number) => Math.exp(-(((t - at) / 0.032) ** 2));
  return Math.min(1, burst(0.02) + 0.75 * burst(0.15));
}

/** Lights the camera that a fast car has just passed. It follows from where the cars are, so a frozen frame shows it too. */
export function createFlashes(ctx: GameContext, track: Track, cameras: readonly number[], uniforms: HighwayUniforms, glow: Material): (sim: SimState, alpha: number) => void {
  const lanes = cameras.length > 0 ? track.lanes(cameras[0]!) : [];
  const lamps = new InstancedMesh(new PlaneGeometry(1.1, 1.1), glow, Math.max(1, lanes.length));
  const color = new Color();
  const matrix = new Matrix4();
  lamps.setColorAt(0, color);
  lamps.name = 'highway-camera-flash';
  lamps.frustumCulled = false;
  lamps.layers.set(LAYER.DETAIL_NO_REFLECT);
  ctx.scene.add(lamps);

  return (sim, alpha) => {
    const { length } = track;
    const player = lerpState(sim.player, alpha).s;
    // The road shader paints the line of one camera: the next, or the one just passed.
    let next = Infinity;
    let strength = 0;
    let at = 0;
    for (const camera of cameras) {
      const ahead = (((camera + 80 - player) % length) + length) % length;
      if (ahead < next) {
        next = ahead;
        uniforms.uHwCamera.value = camera;
      }
      for (const car of [sim.player, ...sim.rivals]) {
        if (car.speed < LIMIT) continue;
        const { s } = lerpState(car, alpha);
        const past = (((s - camera) % length) + length) % length;
        if (past > AFTERGLOW) continue;
        const now = flashAt(past / car.speed);
        if (now <= strength) continue;
        strength = now;
        at = s - past;
      }
    }
    const z = ctx.space.toZ(at);
    uniforms.uHwFlash.value.set(z, strength);
    lamps.count = strength > 0.01 ? lanes.length : 0;
    lanes.forEach((x, i) => {
      lamps.setMatrixAt(i, matrix.makeScale(2.2, 2.2, 1).setPosition(x, CAMERA.housing, z + 0.5));
      lamps.setColorAt(i, color.setRGB(5 * strength, 5.4 * strength, 6 * strength));
    });
    lamps.instanceMatrix.needsUpdate = true;
    lamps.instanceColor!.needsUpdate = true;
  };
}

/** Plate that announces a camera: a white camera on blue. */
export function cameraPlate(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0d4a94';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = g.fillStyle = '#f3f6f8';
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(12, 12, 232, 232, 20);
  g.stroke();
  g.beginPath();
  g.roundRect(46, 92, 126, 84, 12);
  g.fill();
  g.beginPath();
  for (const [x, y] of [[182, 120], [216, 96], [216, 172], [182, 148]] as const) g.lineTo(x, y);
  g.fill();
  g.fillRect(74, 72, 44, 20);
  g.fillStyle = '#0d4a94';
  g.beginPath();
  g.arc(109, 134, 24, 0, Math.PI * 2);
  g.fill();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
