import type { AutoQuality } from '../core/autoQuality';
import { MUSIC_TRACKS } from '../core/music';
import { CAMERA_VIEWS, KEY_ACTIONS, PAD_ACTIONS, defaultPreferences, isLightened, VOLUMES, type KeyAction, type PadAction } from '../core/preferences';
import type { RenderModule } from '../core/types';
import type { SHIPPED } from '../core/ui';
import { assistControls } from './assists';
import { bindButton, bindKey, clearSpareKey } from './bindings';
import { choice, slider, Tabs, toggle, type Control } from './controls';
import { h } from './dom';
import { keyLabel, padLabel, QUALITY_NAMES, VIEW_NAMES } from './labels';
import { savePage } from './saves';
import { heading, item, type MenuHost, type Press, type Screen } from './screens';
import { FRAME_RATE_CHANGED } from './frameRate';
import { TRACK_SKIPPED } from './nowPlaying';

const ACTION_NAMES: Readonly<Record<KeyAction, string>> = {
  throttle: 'Accelerate', brake: 'Brake and reverse', left: 'Steer left', right: 'Steer right', handbrake: 'Handbrake',
  shiftUp: 'Shift up', shiftDown: 'Shift down', clutch: 'Clutch', camera: 'Change camera', lookBack: 'Look back', rewind: 'Rewind',
  recover: 'Reset the car', pause: 'Pause', boost: 'Boost', frameRate: 'Show frame rate', nextTrack: 'Next music track',
};
const VOLUME_NAMES = { master: 'Everything', engine: 'Engine', effects: 'Tyres and crashes', ambience: 'Rain and city', music: 'Music' } as const;

/** What is drawn now, in words. */
export function resolutionText({ share, sharpened }: RenderModule['shown']): string {
  const percent = `${Math.round(share * 100)} % per side`;
  if (sharpened) return `${percent}, enlarged and sharpened`;
  return share < 1 ? `${percent} at this quality` : 'Full';
}

export function settingsScreen(host: MenuHost, shipped: typeof SHIPPED, chip: string, auto: AutoQuality, shown: RenderModule['shown']): Screen {
  const p = host.preferences;
  const controls: Control[] = [];
  const page = (...parts: (Control | HTMLElement | false)[]) => {
    const el = h('div', { class: 'page' });
    for (const part of parts) {
      if (part === false) continue;
      if (part instanceof HTMLElement) el.append(part);
      else {
        controls.push(part);
        el.append(part.el);
      }
    }
    return el;
  };
  const save = <T>(set: (value: T) => void) => (value: T) => {
    set(value);
    host.changed();
  };
  const tabs = new Tabs();

  const resolution = shipped.dynamicResolution && choice('Resolution', [['auto', 'Automatic'], ['full', 'Full']],
    () => (p.dynamicResolution ? 'auto' : 'full'), save((v) => (p.dynamicResolution = v === 'auto')),
    'Automatic lowers it while the game runs slowly and, with Quality on Automatic too, starts a weaker computer at 75 %. Full does neither.',
    undefined, () => {
      const now = resolutionText(shown);
      // Under "Full" it would only say the same again.
      return !p.dynamicResolution && now === 'Full' ? '' : now;
    });
  /** The picture follows a change at its next frame, and the automatic resolution by itself. */
  let said = '';
  const followResolution = () => {
    const now = resolutionText(shown);
    if (now === said || !resolution) return;
    said = now;
    resolution.refresh();
  };
  const loadedQuality = p.quality;
  const lightNote = h('p', { class: 'note' }, 'Low for this visit only, as no GPU was found. What you had saved is unchanged.');
  lightNote.hidden = !isLightened(p);
  const reload = item('Reload with this quality', () => location.reload(), 'A race in progress is lost.');
  const fitReload = () => (reload.hidden = p.quality === loadedQuality);
  const benchmark = item('Run benchmark (about 3 minutes)', () => location.assign('?benchmark'), 'Drives three fixed scenes by itself, the city also from the driver\'s seat, and shows how fast this computer draws them.');
  tabs.add('Graphics', page(
    // At the top, where it is seen without scrolling: the player may be asked to read it out.
    h('p', { class: 'note' }, `Graphics chip: ${chip || 'the browser does not say'}`),
    choice('Quality', [['auto', 'Automatic'], ...(['low', 'medium', 'high', 'ultra'] as const).map((level) => [level, QUALITY_NAMES[level]] as const)],
      () => (p.qualityAuto ? 'auto' : p.quality), save((v) => {
        p.qualityAuto = v === 'auto';
        p.qualityChosen = v !== 'auto';
        p.quality = v === 'auto' ? auto.level() : v;
        lightNote.hidden = !isLightened(p);
        fitReload();
      }), 'Resolution, reflections and shadows. Changes when the game reloads.', undefined,
      () => (p.qualityAuto ? QUALITY_NAMES[p.quality] : '')),
    lightNote,
    reload,
    benchmark,
    toggle('Full screen', () => document.fullscreenElement !== null, (on) => {
      void (on ? document.documentElement.requestFullscreen() : document.exitFullscreen()).catch(() => {});
    }),
    shipped.motionBlur && slider('Motion blur', () => p.motionBlur, save((v) => (p.motionBlur = v))),
    shipped.lensDrops && toggle('Raindrops on the lens', () => p.lensDrops, save((v) => (p.lensDrops = v))),
    resolution,
    choice('Frame rate', [['off', 'Off'], ['short', 'Short'], ['long', 'Long']], () => p.frameRate, save((v) => (p.frameRate = v)), 'Long adds the resolution and the graphics chip.', undefined,
      () => (p.keys.frameRate[0] ? `${keyLabel(p.keys.frameRate[0])} changes it while playing` : 'Has no key yet: choose one under Controls')),
    host.has('chip') && item('How to fix slow graphics', () => host.show('chip')),
  ));
  // Both can change while this screen is open.
  for (const changed of ['fullscreenchange', FRAME_RATE_CHANGED, TRACK_SKIPPED]) document.addEventListener(changed, () => controls.forEach((c) => c.refresh()));

  tabs.add('View', page(
    shipped.cameraViews && choice('Camera', CAMERA_VIEWS.map((v) => [v, VIEW_NAMES[v]] as const), () => p.cameraView, save((v) => (p.cameraView = v)), '', undefined,
      () => (p.keys.camera[0] ? `${keyLabel(p.keys.camera[0])} changes it while driving` : 'Has no key yet: choose one under Controls')),
    choice('Speed in', [['kmh', 'km/h'], ['mph', 'mph']], () => p.units, save((v) => (p.units = v))),
    slider('Camera shake', () => p.cameraShake, save((v) => (p.cameraShake = v))),
    slider('Wider view at speed', () => p.fovEffect, save((v) => (p.fovEffect = v)), { note: 'Lower it if fast driving makes you dizzy.' }),
    choice('Reduce motion', [['system', 'As the system'], ['on', 'On'], ['off', 'Off']], () => p.reducedMotion, save((v) => (p.reducedMotion = v)),
      'No camera shake and no moving menus.'),
  ));

  const assists = assistControls(host, shipped);
  if (assists.length > 0) tabs.add('Assists', page(...assists));

  /* Controls */
  const usable = KEY_ACTIONS.filter((action) => {
    if (action === 'shiftUp' || action === 'shiftDown') return shipped.gearbox;
    if (action === 'camera') return shipped.cameraViews;
    if (action === 'nextTrack') return shipped.audio;
    if (action === 'clutch' || action === 'lookBack' || action === 'rewind' || action === 'boost') return shipped[action];
    return true;
  });
  const unused = KEY_ACTIONS.filter((action) => !usable.includes(action));
  const bindings = h('div', { class: 'bindings' });
  let waiting = false;
  const stopWaiting = () => {
    waiting = false;
    host.capture(null);
    writeBindings();
  };
  const cell = (id: string, text: string, label: string, wait: string, take: (press: Press) => boolean) => {
    const el = h('button', { type: 'button', class: 'key', 'data-id': id, 'aria-label': `${label}: ${text || 'none'}` }, text || '–');
    el.addEventListener('click', () => {
      waiting = true;
      el.textContent = wait;
      el.toggleAttribute('data-waiting', true);
      host.capture((press) => {
        const cancelled = 'key' in press && press.key === 'Escape';
        if (!cancelled && !take(press)) return;
        if (!cancelled) host.changed();
        stopWaiting();
      });
    });
    return el;
  };
  function writeBindings(): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset['id'];
    const rows = usable.map((action) => {
      const name = ACTION_NAMES[action];
      const key = (slot: 0 | 1) => {
        const code = p.keys[action][slot];
        return cell(`${action}${slot}`, code ? keyLabel(code) : '', slot ? `${name}, spare key` : name, slot ? 'Key, or Delete' : 'Press a key', (press) => {
          if (!('key' in press)) return false;
          if (slot === 1 && press.key === 'Delete') clearSpareKey(p.keys, action);
          else {
            const owner = bindKey(p.keys, action, slot, press.key, unused);
            if (owner !== null) {
              bindings.querySelector('[data-waiting]')!.textContent = `Used: ${ACTION_NAMES[owner]}`;
              return false;
            }
          }
          return true;
        });
      };
      const onPad = (PAD_ACTIONS as readonly string[]).includes(action);
      const button = onPad
        ? cell(`${action}Pad`, padLabel(p.pad[action as PadAction]), `${name}, gamepad`, 'Press a button', (press) => {
            if (!('button' in press)) return false;
            bindButton(p.pad, action as PadAction, press.button);
            return true;
          })
        : h('span', { class: 'key fixed' }, action === 'left' ? 'Left stick ←' : action === 'right' ? 'Left stick →' : '–');
      return h('div', { class: 'binding' }, h('span', { class: 'name' }, name), key(0), key(1), button);
    });
    bindings.replaceChildren(
      h('div', { class: 'binding head', 'aria-hidden': 'true' }, h('span'), h('span', {}, 'Key'), h('span', {}, 'Spare key'), h('span', {}, 'Gamepad')),
      ...rows,
    );
    if (focused) bindings.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus();
  }
  writeBindings();
  tabs.add('Controls', page(
    bindings,
    item('Back to the standard controls', () => {
      const standard = defaultPreferences();
      p.keys = standard.keys;
      p.pad = standard.pad;
      host.changed();
      writeBindings();
    }),
  ));

  tabs.add('Steering', page(
    shipped.steeringResponse && slider('Sensitivity', () => p.steeringSensitivity, save((v) => (p.steeringSensitivity = v)), { note: 'How far the wheels turn for the same stick movement.' }),
    shipped.steeringResponse && slider('Calm centre', () => p.steeringCurve, save((v) => (p.steeringCurve = v)), { note: 'Small stick movements steer less.' }),
    slider('Stick dead zone', () => p.stickDeadzone, save((v) => (p.stickDeadzone = v)), { max: 0.4, note: 'Raise it if the car drifts to one side by itself.' }),
    shipped.pedalDeadzones && slider('Accelerator dead zone', () => p.throttleDeadzone, save((v) => (p.throttleDeadzone = v)), { max: 0.4 }),
    shipped.pedalDeadzones && slider('Brake dead zone', () => p.brakeDeadzone, save((v) => (p.brakeDeadzone = v)), { max: 0.4 }),
    shipped.vibration && slider('Vibration', () => p.vibration, save((v) => (p.vibration = v))),
  ));

  if (shipped.audio) {
    tabs.add('Sound', page(
      ...VOLUMES.map((v) => slider(VOLUME_NAMES[v], () => p.volume[v], save((value) => (p.volume[v] = value)))),
      choice('Music track', [['drive', 'To fit the drive'], ['shuffle', 'Shuffle'], ...MUSIC_TRACKS.map((t) => [t.id, t.name] as const)],
        () => p.music, save((v) => (p.music = v)), 'To fit the drive changes with the map and in a chase.', undefined,
        () => (p.keys.nextTrack[0] ? `${keyLabel(p.keys.nextTrack[0])} skips to the next track` : 'Skipping has no key yet: choose one under Controls')),
    ));
  }

  const saves = savePage(host);
  if (saves) tabs.add('Save game', page(saves));

  const el = h('section', { class: 'screen wide', 'aria-label': 'Settings' }, h('header', {}, heading('Settings'), tabs.bar), tabs.body);
  tabs.show(0);
  return {
    el,
    open() {
      controls.forEach((c) => c.refresh());
      fitReload();
      // It leaves the page, which would lose a race.
      benchmark.hidden = host.view.session !== null || host.view.results !== null;
      writeBindings();
    },
    update: followResolution,
    focus: () => tabs.focus(),
    close() {
      if (waiting) stopWaiting();
    },
    tab: (step) => tabs.step(step),
  };
}
