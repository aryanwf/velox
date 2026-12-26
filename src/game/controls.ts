import { KEY_ACTIONS, PAD_ACTIONS, type KeyAction, type PadAction, type Preferences } from '../core/preferences';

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

/** D-pad left and right in the standard layout. */
const PAD_LEFT = 14;
const PAD_RIGHT = 15;

/**
 * Keyboard and gamepad, with the player's own bindings. The simulation only ever sees the resulting Controls,
 * so a run can be replayed from them.
 */
export class Input {
  readonly controls = neutral();
  /** The gamepad was touched last. */
  usingPad = false;
  private readonly down = new Set<string>();
  private padPause = false;

  constructor(
    target: Window,
    private readonly preferences: Preferences,
    private readonly onPress: (press: 'pause' | 'start') => void,
  ) {
    target.addEventListener('keydown', (e) => {
      // Typing in a field or working a menu control is not driving.
      if ((e.target as Element | null)?.closest?.('input, select, textarea, button')) return;
      const action = this.action(e.code);
      if (action) e.preventDefault();
      if (e.repeat) return;
      this.usingPad = false;
      this.down.add(e.code);
      this.refresh();
      if (action === 'pause') onPress('pause');
      else if (e.code === 'Enter') onPress('start');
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

  private action(code: string): KeyAction | undefined {
    return KEY_ACTIONS.find((action) => this.preferences.keys[action].includes(code));
  }

  private refresh(): void {
    const c = this.controls;
    const { keys, pad: buttons, stickDeadzone } = this.preferences;
    const on = (action: KeyAction) => (keys[action].some((code) => this.down.has(code)) ? 1 : 0);
    c.steer = on('right') - on('left');
    c.throttle = on('throttle');
    c.brake = on('brake');
    c.boost = on('boost') === 1;
    c.handbrake = on('handbrake') === 1;
    c.recover = on('recover') === 1;

    const pad = navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard');
    if (!pad) return;
    const held = (action: PadAction) => pad.buttons[buttons[action]]?.value ?? 0;
    const stick = pad.axes[0] ?? 0;
    const travel = Math.max(0, Math.abs(stick) - stickDeadzone) / (1 - stickDeadzone);
    if (travel > 0 || PAD_ACTIONS.some((action) => held(action) > 0.5)) this.usingPad = true;
    // Gentle around the centre, full at the edge.
    if (travel > 0) c.steer = Math.sign(stick) * Math.min(1, travel) ** 1.6;
    const across = (pad.buttons[PAD_RIGHT]?.value ?? 0) - (pad.buttons[PAD_LEFT]?.value ?? 0);
    if (across !== 0) c.steer = across;
    c.throttle = Math.max(c.throttle, held('throttle'));
    c.brake = Math.max(c.brake, held('brake'));
    c.boost ||= held('boost') > 0.5;
    c.handbrake ||= held('handbrake') > 0.5;
    c.recover ||= held('recover') > 0.5;
    const pause = held('pause') > 0.5;
    if (pause && !this.padPause) this.onPress('pause');
    this.padPause = pause;
  }
}
