export interface Controls {
  /** -1..1, + is right. */
  steer: number;
  throttle: number;
  brake: number;
  boost: boolean;
}

export const neutral = (): Controls => ({ steer: 0, throttle: 0, brake: 0, boost: false });

const DRIVING_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space', 'ShiftLeft',
]);

export class Keyboard {
  readonly controls = neutral();
  private readonly down = new Set<string>();

  constructor(target: Window, onPress: (code: string) => void) {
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

  private refresh(): void {
    const on = (...codes: string[]) => (codes.some((c) => this.down.has(c)) ? 1 : 0);
    this.controls.steer = on('ArrowRight', 'KeyD') - on('ArrowLeft', 'KeyA');
    this.controls.throttle = on('ArrowUp', 'KeyW');
    this.controls.brake = on('ArrowDown', 'KeyS', 'Space');
    this.controls.boost = this.down.has('ShiftLeft');
  }
}
