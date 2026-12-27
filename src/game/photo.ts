import { lerpState, type FrameInfo, type GameContext } from '../core/types';
import { PHOTO_RANGE, type PhotoSettings } from '../core/ui';
import { armRoom, type Obstacle } from './armRoom';
import { sideRoom } from './chaseCamera';
import type { Body } from './contact';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Height of the point it looks at, and the lowest place of the camera above the road. */
const AIM = 0.6;
const LOWEST = 0.22;

/** A camera on a string around the standing car. Turning and height come from LookAround, as while driving. */
export class PhotoCamera {
  active = false;

  /** `settings` belong to the session, which changes them for the interface. */
  constructor(
    surface: EventTarget,
    readonly settings: { -readonly [K in keyof PhotoSettings]: PhotoSettings[K] },
  ) {
    surface.addEventListener('wheel', (e) => {
      if (this.active) settings.distance = clamp(settings.distance * Math.exp((e as WheelEvent).deltaY * 0.001), ...PHOTO_RANGE.distance);
    });
  }

  /** `yaw` is the turn around the car, 0 from behind; `lift` -1 at the road .. 1 from above. */
  place(ctx: GameContext, frame: FrameInfo, yaw: number, lift: number, me: Body | null = null, others: readonly Obstacle[] = []): void {
    const { distance, lens, tilt } = this.settings;
    const { camera, space, track } = ctx;
    const { player } = frame.sim;
    const { s, x, yaw: heading } = lerpState(player, frame.alpha);
    const turn = heading + yaw;
    const above = lift < 0 ? 0.16 + 0.2 * lift : 0.16 + 1.2 * lift;
    let arm = distance * Math.cos(above);
    const across = Math.abs(Math.sin(turn)) * arm;
    const room = sideRoom(track, x, s - Math.cos(turn) * arm, Math.sin(turn) < 0 ? -1 : 1);
    if (across > room) arm = Math.max(Math.min(PHOTO_RANGE.distance[0], arm), (arm * room) / across);
    // In traffic it stops in front of the other cars.
    const free = me ? armRoom(track, me, others, turn, Math.tan(above), AIM, arm) : { arm, rise: 0 };
    const share = free.arm / arm;
    arm = free.arm;
    const ground = { x: 0, y: 0, z: space.toZ(s - Math.cos(turn) * arm) };
    space.place(ground);
    const aim = AIM + player.bob;
    const height = Math.max(ground.y + LOWEST, aim + distance * Math.sin(above) * Math.min(1, share) + free.rise);
    camera.near = 0.1;
    camera.fov = lens;
    camera.position.set(x + Math.sin(turn) * arm, height, space.toZ(s) + Math.cos(turn) * arm);
    camera.rotation.set(-Math.atan2(height - aim, arm), turn, tilt, 'YXZ');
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
