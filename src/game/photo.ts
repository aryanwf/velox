import { lerpState, type FrameInfo, type GameContext } from '../core/types';
import { sideRoom } from './chaseCamera';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Metres from the middle of the car. */
const DISTANCE = [2.9, 14] as const;
/** Degrees, from a long lens to a wide one. */
const LENS = [14, 80] as const;
const MOST_TILT = 0.6;
/** Height of the point it looks at, and the lowest place of the camera above the road. */
const AIM = 0.6;
const LOWEST = 0.22;

/** Key, what it changes, and by how much a second: a factor for the first two, radians for the last. */
const KEYS: Readonly<Record<string, readonly ['distance' | 'lens' | 'tilt', number]>> = {
  ArrowUp: ['distance', -0.8], ArrowDown: ['distance', 0.8], ArrowLeft: ['lens', -0.8], ArrowRight: ['lens', 0.8], KeyQ: ['tilt', 0.7], KeyE: ['tilt', -0.7],
};

/** A camera on a string around the standing car. Turning and height come from LookAround, as while driving. */
export class PhotoCamera {
  active = false;
  distance = 6;
  lens = 38;
  tilt = 0;
  private readonly down = new Set<string>();
  private last = 0;

  constructor(surface: Window) {
    surface.addEventListener('wheel', (e) => {
      if (this.active) this.distance = clamp(this.distance * Math.exp(e.deltaY * 0.001), ...DISTANCE);
    });
    surface.addEventListener('keydown', (e) => {
      if (!this.active || !KEYS[e.code]) return;
      e.preventDefault();
      this.down.add(e.code);
    });
    surface.addEventListener('keyup', (e) => this.down.delete(e.code));
    surface.addEventListener('blur', () => this.down.clear());
  }

  open(): void {
    this.active = true;
    this.distance = 6;
    this.lens = 38;
    this.tilt = 0;
    this.down.clear();
  }

  /** `yaw` is the turn around the car, 0 from behind; `lift` -1 at the road .. 1 from above. */
  place(ctx: GameContext, frame: FrameInfo, yaw: number, lift: number): void {
    const dt = clamp(frame.time - this.last, 0, 0.1);
    this.last = frame.time;
    for (const code of this.down) {
      const [what, rate] = KEYS[code]!;
      if (what === 'tilt') this.tilt = clamp(this.tilt + rate * dt, -MOST_TILT, MOST_TILT);
      else {
        const [least, most] = what === 'lens' ? LENS : DISTANCE;
        this[what] = clamp(this[what] * Math.exp(rate * dt), least, most);
      }
    }
    const { camera, space, track } = ctx;
    const { player } = frame.sim;
    const { s, x, yaw: heading } = lerpState(player, frame.alpha);
    const turn = heading + yaw;
    const above = lift < 0 ? 0.16 + 0.2 * lift : 0.16 + 1.2 * lift;
    let arm = this.distance * Math.cos(above);
    const across = Math.abs(Math.sin(turn)) * arm;
    const room = sideRoom(track, x, s - Math.cos(turn) * arm, Math.sin(turn) < 0 ? -1 : 1);
    if (across > room) arm = Math.max(Math.min(DISTANCE[0], arm), (arm * room) / across);
    const ground = { x: 0, y: 0, z: space.toZ(s - Math.cos(turn) * arm) };
    space.place(ground);
    const aim = AIM + player.bob;
    const height = Math.max(ground.y + LOWEST, aim + this.distance * Math.sin(above));
    camera.near = 0.1;
    camera.fov = this.lens;
    camera.position.set(x + Math.sin(turn) * arm, height, space.toZ(s) + Math.cos(turn) * arm);
    camera.rotation.set(-Math.atan2(height - aim, arm), turn, this.tilt, 'YXZ');
    camera.updateProjectionMatrix();
  }
}

/** Saves the picture that is being drawn. Call before rendering: the canvas can only be read right after it. */
export function savePicture(canvas: HTMLCanvasElement): void {
  queueMicrotask(() =>
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `neon-street-racer-${new Date().toISOString().slice(0, 19).replace(/\D/g, '-')}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    }, 'image/png'),
  );
}
