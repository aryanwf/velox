import type { Press } from './screens';

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface NavTarget {
  /** The part of the page that takes input, or null while driving. */
  scope(): HTMLElement | null;
  back(): void;
  /** Shoulder buttons, Q and E. */
  tab(step: -1 | 1): void;
  /** The pause key or button, in or out of a menu. Returns whether it was used. */
  pause(code: string): boolean;
  pausePad(button: number): boolean;
  /** Takes the next key or button when a binding is being changed. Returns whether it was used. */
  capture(press: Press): boolean;
}

const ARROWS: Readonly<Record<string, Direction>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const FOCUSABLE = 'button:not([disabled]), [tabindex="0"], input:not([disabled]), a[href]';
const REPEAT_FIRST = 380;
const REPEAT_NEXT = 110;

const middle = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** The nearest control in that direction. Distance across the direction counts more, so lists and grids both feel straight. */
function nearest(from: HTMLElement, all: readonly HTMLElement[], direction: Direction): HTMLElement | null {
  const a = from.getBoundingClientRect();
  const vertical = direction === 'up' || direction === 'down';
  const sign = direction === 'up' || direction === 'left' ? -1 : 1;
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const el of all) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    const along = vertical ? sign * (middle(b).y - middle(a).y) : sign * (middle(b).x - middle(a).x);
    if (along < 4) continue;
    const across = vertical
      ? Math.max(0, b.left - a.right, a.left - b.right)
      : Math.max(0, b.top - a.bottom + 1, a.top - b.bottom + 1);
    // Sideways only within the same row: anything else would be a surprise.
    if (!vertical && across > 0) continue;
    const score = along + across * 3 + (vertical ? Math.abs(b.left - a.left) * 0.05 : 0);
    if (score < least) {
      least = score;
      best = el;
    }
  }
  return best;
}

/** One way through every menu for keyboard, gamepad and mouse. There is a single highlight: the focused control. */
export class Navigator {
  /** Which device was used last, for the hints. */
  onPad = false;
  /** The right stick, for turning the car in the garage. */
  readonly stick = { x: 0, y: 0 };
  private held: Direction | null = null;
  private nextRepeat = 0;
  private buttons: boolean[] = [];

  constructor(
    private readonly target: NavTarget,
    private readonly deviceChanged: () => void,
  ) {
    window.addEventListener('keydown', (e) => this.key(e), true);
    window.addEventListener('pointermove', (e) => {
      this.device(false);
      if (e.pointerType !== 'mouse' || (e.movementX === 0 && e.movementY === 0)) return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(FOCUSABLE);
      const scope = this.target.scope();
      if (el && scope?.contains(el) && document.activeElement !== el && e.buttons === 0 && !this.typing()) el.focus({ preventScroll: true });
    });
  }

  controls(): HTMLElement[] {
    const scope = this.target.scope();
    return scope ? [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null) : [];
  }

  move(direction: Direction): void {
    const all = this.controls();
    const active = document.activeElement as HTMLElement | null;
    if (!active || !all.includes(active)) {
      all[0]?.focus();
      return;
    }
    if ((direction === 'left' || direction === 'right') && active.hasAttribute('data-adjust')) {
      active.dispatchEvent(new CustomEvent('adjust', { detail: direction === 'left' ? -1 : 1 }));
      return;
    }
    // In a bar everything stands side by side, and left and right change the values.
    const inRow = (direction === 'up' || direction === 'down') && this.target.scope()?.hasAttribute('data-row');
    // Up from a corner goes to what comes before it: by distance alone, the widest line would win.
    const back = direction === 'up' && active.hasAttribute('data-corner');
    // And a corner is the end of the way, not a short cut: it is reached where nothing else lies in that direction.
    const inner = all.filter((el) => !el.hasAttribute('data-corner'));
    let next = inRow || back ? (all[all.indexOf(active) + (direction === 'up' ? -1 : 1)] ?? null) : (nearest(active, inner, direction) ?? nearest(active, all, direction));
    // Lists wrap around.
    if (!next && direction === 'down') next = all[0]!;
    if (!next && direction === 'up') next = all.at(-1)!;
    next?.focus();
    next?.scrollIntoView({ block: 'nearest' });
  }

  private typing(): boolean {
    return document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text';
  }

  private device(pad: boolean): void {
    if (pad === this.onPad) return;
    this.onPad = pad;
    this.deviceChanged();
  }

  private key(e: KeyboardEvent): void {
    this.device(false);
    const stop = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (this.target.capture({ key: e.code, repeat: e.repeat })) return stop();
    if (!e.repeat && !this.typing() && this.target.pause(e.code)) return stop();
    if (!this.target.scope()) return;
    if (e.code === 'Escape') {
      if (!e.repeat) this.target.back();
      return stop();
    }
    const arrow = ARROWS[e.code];
    if (arrow && !(this.typing() && (arrow === 'left' || arrow === 'right'))) {
      this.move(arrow);
      return stop();
    }
    if (this.typing()) return;
    if (e.code === 'KeyQ' || e.code === 'KeyE') this.target.tab(e.code === 'KeyQ' ? -1 : 1);
    // Enter and Space reach the focused button by themselves.
    if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) stop();
  }

  /** Once per frame: gamepads have no events. */
  poll(now: number): void {
    let pad: Gamepad | null = null;
    for (const p of navigator.getGamepads()) if (p?.connected && p.mapping === 'standard') pad ??= p;
    if (!pad) return;
    for (let i = 0; i < pad.buttons.length; i++) {
      const down = pad.buttons[i]!.value > 0.5;
      const pressed = down && !this.buttons[i];
      this.buttons[i] = down;
      if (pressed) this.press(i);
    }
    if (!this.target.scope()) {
      this.held = null;
      return;
    }
    const [x = 0, y = 0, turn = 0, tilt = 0] = pad.axes;
    this.stick.x = turn;
    this.stick.y = tilt;
    const on = (i: number) => this.buttons[i] === true;
    const direction: Direction | null =
      on(12) || y < -0.6 ? 'up' : on(13) || y > 0.6 ? 'down' : on(14) || x < -0.6 ? 'left' : on(15) || x > 0.6 ? 'right' : null;
    if (direction === null) this.held = null;
    else if (direction !== this.held || now >= this.nextRepeat) {
      this.device(true);
      this.nextRepeat = now + (direction === this.held ? REPEAT_NEXT : REPEAT_FIRST);
      this.held = direction;
      this.move(direction);
    }
  }

  private press(button: number): void {
    this.device(true);
    if (this.target.capture({ button }) || this.target.pausePad(button) || !this.target.scope()) return;
    if (button === 0) (document.activeElement as HTMLElement | null)?.click();
    else if (button === 1) this.target.back();
    else if (button === 4 || button === 5) this.target.tab(button === 4 ? -1 : 1);
  }
}
