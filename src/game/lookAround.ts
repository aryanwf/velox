const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Seconds after the last touch until the camera swings back, once the car moves. */
const HOLD = 1.6;

/** Turning the camera around the car with the mouse or the right stick. Only the view changes, never the simulation. */
export class LookAround {
  /** Radians around the car, 0 is the camera's usual place, + to its right. */
  yaw = 0;
  /** -1 down at the road .. 1 high above. */
  lift = 0;
  private idle = Infinity;
  private last = 0;
  private dragged = { x: 0, y: 0 };

  constructor(surface: HTMLElement) {
    let from: { x: number; y: number } | null = null;
    surface.addEventListener('pointerdown', (e) => {
      from = { x: e.clientX, y: e.clientY };
      surface.setPointerCapture(e.pointerId);
    });
    surface.addEventListener('pointermove', (e) => {
      if (!from) return;
      this.dragged.x += e.clientX - from.x;
      this.dragged.y += e.clientY - from.y;
      from = { x: e.clientX, y: e.clientY };
    });
    for (const type of ['pointerup', 'pointercancel'] as const) surface.addEventListener(type, () => (from = null));
  }

  /** Once per frame. The stick gives -1..1; `moving` lets the camera return. */
  update(time: number, stickX: number, stickY: number, moving: boolean): void {
    const dt = clamp(time - this.last, 0, 0.1);
    this.last = time;
    const { dragged } = this;
    if (dragged.x !== 0 || dragged.y !== 0 || stickX !== 0 || stickY !== 0) {
      this.yaw -= dragged.x * 0.006 + stickX * 3.2 * dt;
      this.lift = clamp(this.lift + dragged.y * 0.005 - stickY * 1.8 * dt, -1, 1);
      this.idle = 0;
      dragged.x = dragged.y = 0;
      return;
    }
    this.idle += dt;
    if (!moving || this.idle < HOLD) return;
    // The short way round.
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)) * Math.exp(-dt * 4);
    this.lift *= Math.exp(-dt * 4);
    if (Math.abs(this.yaw) + Math.abs(this.lift) < 0.002) this.yaw = this.lift = 0;
  }
}
