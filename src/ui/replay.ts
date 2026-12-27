import type { ReplayView } from '../core/ui';
import { keyButton } from './bar';
import { choice } from './controls';
import { h, Ticks } from './dom';
import { clock } from './format';
import { keyLabel, padLabel, VIEW_NAMES } from './labels';
import type { MenuHost, Press, Screen } from './screens';

/** Shown as shares of the real speed. */
const SPEEDS = [['0.25', 'Quarter speed'], ['0.5', 'Half speed'], ['1', 'Normal speed'], ['2', 'Double speed']] as const;
const PAUSE = { key: 'Space', button: 2 } as const;
/** Milliseconds without a touch of anything until the bar goes away. */
const QUIET = 4000;

const cameraName = (id: string): string => (id === 'roadside' ? 'Roadside' : (VIEW_NAMES[id as keyof typeof VIEW_NAMES] ?? id));

/** The last run again, over a slim bar that goes away while nobody touches anything. */
export function replayScreen(host: MenuHost): Screen {
  const { view, actions, preferences } = host;
  const now = (): ReplayView | null => view.replay ?? null;
  const pause = () => actions.setReplay!({ paused: !now()?.paused });

  const time = h('span');
  const ticks = new Ticks(40);
  const speed = choice('Speed', SPEEDS, () => String(now()?.speed ?? 1) as (typeof SPEEDS)[number][0], (value) => actions.setReplay!({ speed: Number(value) }));
  const pausing = keyButton('Pause', () => (host.onPad ? padLabel(PAUSE.button) : keyLabel(PAUSE.key)), pause);
  // The game listens to this key itself, as while driving.
  const camera = keyButton('', () => (host.onPad ? padLabel(preferences.pad.camera) : keyLabel(preferences.keys.camera[0] ?? '')), () => actions.nextReplayCamera!());
  camera.el.classList.add('replay-camera');
  const leave = keyButton('Back', () => (host.onPad ? padLabel(1) : keyLabel('Escape')), () => host.back());
  const buttons = [pausing, camera, leave];
  const bar = h('div', { class: 'bar' },
    h('div', { class: 'line replay-time' }, h('span', {}, 'Replay'), time, ticks.el),
    speed.el,
    h('div', { class: 'bar-buttons' }, ...buttons.map((b) => b.el)),
  );
  const el = h('section', { class: 'screen with-bar replay', 'aria-label': 'Replay', 'data-row': '' }, bar);

  let touched = 0;
  let shown = '';
  const touch = () => (touched = performance.now());
  const hide = (on: boolean) => {
    if (on === el.hasAttribute('data-hidden')) return;
    el.toggleAttribute('data-hidden', on);
    document.body.style.cursor = on ? 'none' : '';
  };

  return {
    el,
    open() {
      touch();
      window.addEventListener('pointerdown', touch);
      window.addEventListener('pointermove', touch);
      speed.refresh();
    },
    // The first thing to want is a pause.
    focus: () => pausing.el.focus(),
    close() {
      hide(false);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('pointermove', touch);
    },
    // Q and E, or the shoulder buttons: slower and faster, without going round.
    tab(step) {
      const at = SPEEDS.findIndex(([value]) => Number(value) === now()?.speed);
      const next = SPEEDS[at + step];
      if (next) actions.setReplay!({ speed: Number(next[0]) });
      speed.refresh();
    },
    press(press: Press) {
      touch();
      if ('key' in press ? press.key !== PAUSE.key : press.button !== PAUSE.button) return false;
      if (!('key' in press && press.repeat)) pause();
      return true;
    },
    deviceChanged: () => buttons.forEach((b) => b.rename()),
    update(at) {
      const replay = now();
      if (!replay) return;
      hide(!replay.paused && at - touched > QUIET);
      const state = `${clock(replay.now, false)} of ${clock(replay.of, false)}`;
      ticks.set(replay.now / replay.of);
      const all = `${state} ${replay.paused} ${replay.camera}`;
      if (all === shown) return;
      shown = all;
      time.textContent = state;
      pausing.say(replay.paused ? 'Play' : 'Pause');
      camera.say(cameraName(replay.camera));
    },
  };
}
