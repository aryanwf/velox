import { KEY_ACTIONS, PAD_ACTIONS, type KeyAction, type PadAction, type Preferences } from '../core/preferences';

export interface Controls {
  /** -1..1, + is right. */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  /** Puts the car back in the nearest lane. */
  recover: boolean;
  /** From keys, which are only on or off: the car then steers and presses the pedals progressively. */
  digital: boolean;
  /** An autopilot asks for a speed across the road (m/s, + is right) instead of steering. */
  across?: number;
  /** With `across`: curvature of its path on top of the road's, 1/m, + bends right. */
  curve?: number;
}

export const neutral = (): Controls => ({ steer: 0, throttle: 0, brake: 0, handbrake: false, shiftUp: false, shiftDown: false, recover: false, digital: true });

/** D-pad left and right in the standard layout. */
const PAD_LEFT = 14;
const PAD_RIGHT = 15;
/** One press, one action: these must not be missed, however short the press. */
const TAPS = ['shiftUp', 'shiftDown', 'recover'] as const;
type Tap = (typeof TAPS)[number];
/** The same for what the picture reads, once per frame. */
const VIEW_TAPS = ['camera'] as const;
type ViewTap = (typeof VIEW_TAPS)[number];

/**
 * Keyboard and gamepad, with the player's own bindings. The simulation only ever sees the resulting Controls,
 * so a run can be replayed from them.
 */
export class Input {
  readonly controls = neutral();
  private readonly down = new Set<string>();
  /** Right stick, -1..1. */
  readonly look = { x: 0, y: 0 };
  /** Pressed since the last step of the simulation, even if released again already. */
  private readonly tapped = new Set<Tap>();
  /** Buttons that were down at the last look at the gamepad. */
  private readonly padHeld = new Set<Tap | ViewTap>();
  private readonly viewTapped = new Set<ViewTap>();
  /** The gamepad was touched last. */
  private usingPad = false;
  private lastRumble = 0;

  constructor(
    target: Window,
    private readonly preferences: Preferences,
  ) {
    target.addEventListener('keydown', (e) => {
      // Typing in a field or working a menu control is not driving.
      const target = e.target as Element | null;
      if (target?.closest?.('input, select, textarea')) return;
      // The bar of the replay has a button in focus, and the camera key has to work there.
      for (const tap of VIEW_TAPS) if (!e.repeat && this.preferences.keys[tap].includes(e.code)) this.viewTapped.add(tap);
      if (target?.closest?.('button')) return;
      const action = this.action(e.code);
      // The frame rate key belongs to the UI, and with Ctrl it stays the browser's.
      if (action && action !== 'frameRate') e.preventDefault();
      if (e.repeat) return;
      this.usingPad = false;
      this.down.add(e.code);
      for (const tap of TAPS) if (this.preferences.keys[tap].includes(e.code)) this.tapped.add(tap);
      this.refresh();
    });
    target.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.refresh();
    });
    target.addEventListener('blur', () => {
      this.down.clear();
      this.tapped.clear();
      this.viewTapped.clear();
      this.refresh();
    });
  }

  /** Shakes the pad: `rough` for the body, `fine` for the tyres, and the triggers where the browser supports them. 0..1 each. */
  rumble(rough: number, fine: number, left: number, right: number): void {
    const strength = this.preferences.vibration;
    const now = performance.now();
    if (!this.usingPad || strength === 0 || now - this.lastRumble < 60) return;
    const pad = navigator.getGamepads().find((p) => p?.connected);
    const actuator = pad?.vibrationActuator as (GamepadHapticActuator & { effects?: string[] }) | undefined;
    if (!actuator || rough + fine + left + right < 0.02) return;
    this.lastRumble = now;
    const cap = (v: number) => Math.min(1, Math.max(0, v * strength));
    const effect = { duration: 90, strongMagnitude: cap(rough), weakMagnitude: cap(fine), leftTrigger: cap(left), rightTrigger: cap(right) };
    const kind = actuator.effects?.includes('trigger-rumble') ? 'trigger-rumble' : 'dual-rumble';
    actuator.playEffect(kind as GamepadHapticEffectType, effect).catch(() => {});
  }

  /** Whether the player holds the key or button of an action that only changes the view. */
  holds(action: 'camera' | 'lookBack' | 'rewind'): boolean {
    const pad = navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard');
    return this.preferences.keys[action].some((code) => this.down.has(code)) || (pad?.buttons[this.preferences.pad[action]]?.pressed ?? false);
  }

  /** Once per rendered frame: gamepads have no events. */
  poll(): void {
    if (navigator.getGamepads().some((p) => p?.connected)) this.refresh();
  }

  /** After every step of the simulation: what was pressed before it has been read. */
  read(): void {
    if (this.tapped.size === 0) return;
    this.tapped.clear();
    this.refresh();
  }

  /** Whether it was pressed since the last call. */
  took(action: ViewTap): boolean {
    return this.viewTapped.delete(action);
  }

  private action(code: string): KeyAction | undefined {
    return KEY_ACTIONS.find((action) => this.preferences.keys[action].includes(code));
  }

  private refresh(): void {
    const c = this.controls;
    const { keys, pad: buttons, stickDeadzone, throttleDeadzone, brakeDeadzone, steeringSensitivity, steeringCurve } = this.preferences;
    const on = (action: KeyAction) => (keys[action].some((code) => this.down.has(code)) ? 1 : 0);
    c.steer = on('right') - on('left');
    c.throttle = on('throttle');
    c.brake = on('brake');
    c.handbrake = on('handbrake') === 1;
    c.digital = true;
    for (const tap of TAPS) c[tap] = on(tap) === 1 || this.tapped.has(tap);

    const pad = navigator.getGamepads().find((p) => p?.connected && p.mapping === 'standard');
    if (!pad) return;
    const held = (action: PadAction) => pad.buttons[buttons[action]]?.value ?? 0;
    const stick = pad.axes[0] ?? 0;
    const travel = Math.max(0, Math.abs(stick) - stickDeadzone) / (1 - stickDeadzone);
    if (travel > 0 || PAD_ACTIONS.some((action) => held(action) > 0.5)) this.usingPad = true;
    // Gentle around the centre, full at the edge. More sensitivity reaches full lock before the end of the travel.
    if (travel > 0) c.steer = Math.sign(stick) * Math.min(1, travel * (0.5 + steeringSensitivity)) ** (1 + 1.4 * steeringCurve);
    const turned = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
    this.look.x = turned(pad.axes[2] ?? 0);
    this.look.y = turned(pad.axes[3] ?? 0);
    const across = (pad.buttons[PAD_RIGHT]?.value ?? 0) - (pad.buttons[PAD_LEFT]?.value ?? 0);
    if (across !== 0) c.steer = across;
    const pedal = (action: PadAction, dead: number) => Math.max(0, held(action) - dead) / (1 - dead);
    c.throttle = Math.max(c.throttle, pedal('throttle', throttleDeadzone));
    c.brake = Math.max(c.brake, pedal('brake', brakeDeadzone));
    c.handbrake ||= held('handbrake') > 0.5;
    /** Down now, and whether it went down since the last look. */
    const press = (tap: Tap | ViewTap): [now: boolean, fresh: boolean] => {
      const now = held(tap) > 0.5;
      const fresh = now && !this.padHeld.has(tap);
      if (now) this.padHeld.add(tap);
      else this.padHeld.delete(tap);
      return [now, fresh];
    };
    for (const tap of TAPS) {
      const [now, fresh] = press(tap);
      if (fresh) this.tapped.add(tap);
      c[tap] ||= now || this.tapped.has(tap);
    }
    for (const tap of VIEW_TAPS) if (press(tap)[1]) this.viewTapped.add(tap);
    c.digital = !this.usingPad || across !== 0;
  }
}
