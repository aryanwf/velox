export interface Controls {
  /** -1..1, + is right. */
  steer: number;
  throttle: number;
  brake: number;
  boost: boolean;
  handbrake: boolean;
  /** Puts the car back in the nearest lane. */
  recover: boolean;
}

export const neutral = (): Controls => ({ steer: 0, throttle: 0, brake: 0, boost: false, handbrake: false, recover: false });

const DRIVING_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyR',
]);

const STICK_DEADZONE = 0.12;

/** Keyboard and gamepad. The simulation only ever sees the resulting Controls, so a run can be replayed from them. */
export class Input {
  readonly controls = neutral();
  private readonly down = new Set<string>();
  private padStart = false;

  constructor(
    target: Window,
    private readonly onPress: (code: string) => void,
  ) {
    target.addEventListener('keydown', (e) => {
      if (DRIVING_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      this.refresh();
      onPress(e.code);
    });
    target.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.refresh();
    });
    target.addEventListener('blur', () => {
      this.down.clear();
      this.refresh();
    });
  }

  /** Once per rendered frame: gamepads have no events. */
  poll(): void {
    if (navigator.getGamepads().some((p) => p?.connected)) this.refresh();
  }

  private refresh(): void {
    const c = this.controls;
    const on = (...codes: string[]) => (codes.some((code) => this.down.has(code)) ? 1 : 0);
    c.steer = on('ArrowRight', 'KeyD') - on('ArrowLeft', 'KeyA');
    c.throttle = on('ArrowUp', 'KeyW');
    c.brake = on('ArrowDown', 'KeyS');
    c.boost = on('ShiftLeft', 'ShiftRight') === 1;
    c.handbrake = on('Space') === 1;
    c.recover = on('KeyR') === 1;

    const pad = navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard');
    if (!pad) return;
    const button = (i: number) => pad.buttons[i]?.value ?? 0;
    const stick = pad.axes[0] ?? 0;
    const travel = Math.max(0, Math.abs(stick) - STICK_DEADZONE) / (1 - STICK_DEADZONE);
    // Gentle around the centre, full at the edge.
    if (travel > 0) c.steer = Math.sign(stick) * Math.min(1, travel) ** 1.6;
    c.throttle = Math.max(c.throttle, button(7));
    c.brake = Math.max(c.brake, button(6));
    c.boost ||= button(0) > 0.5;
    c.handbrake ||= button(1) > 0.5 || button(5) > 0.5;
    c.recover ||= button(3) > 0.5;
    const start = button(9) > 0.5;
    if (start && !this.padStart) this.onPress('PadStart');
    this.padStart = start;
  }
}