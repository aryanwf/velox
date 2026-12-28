import type { AutoQuality } from '../core/autoQuality';
import type { Online } from '../core/online';
import type { Preferences } from '../core/preferences';
import type { FrameInfo, GameContext, RenderModule, VehiclesModule } from '../core/types';
import { usePreferences } from '../core/settings';
import { SHIPPED, type GameUi } from '../core/ui';
import { chipName } from './chipKind';
import { slowChip } from './chipNotice';
import { createFrameRate } from './frameRate';
import { createHud } from './hud';
import { createMenus } from './menus';
import { createNowPlaying } from './nowPlaying';
import { offerEveryMap } from './routes';
import './ui.css';

export interface UiModule {
  /** Once per rendered frame, after the game. */
  update(frame: FrameInfo): void;
  /** After each picture of the running game, not of a frozen one. */
  drawn(now: number): void;
}

// The condition is false at build time in production, so the file with the invented values is left out altogether.
const mock = import.meta.env.DEV && new URLSearchParams(location.search).get('mock') === '1' ? await import('./mock') : null;

const prefersCalm = matchMedia('(prefers-reduced-motion: reduce)');

export function createUi(ctx: GameContext, root: HTMLElement, game: GameUi, vehicles: VehiclesModule, preferences: Preferences, gpu: string, online: Online, autoQuality: AutoQuality, shown: RenderModule['shown']): UiModule {
  const { params } = ctx;
  if (params.hud === 'off') return { update() {}, drawn() {} };
  if (mock) offerEveryMap();
  const view = mock ? mock.mockView(game.view) : game.view;

  const calm = () => (preferences.reducedMotion === 'system' ? prefersCalm.matches : preferences.reducedMotion === 'on');
  const applyMotion = () => document.documentElement.toggleAttribute('data-calm', calm());
  applyMotion();
  prefersCalm.addEventListener('change', applyMotion);

  // Lets the design script show a near miss without having to drive one.
  if (mock) window.addEventListener('keydown', (e) => e.code === 'F8' && ctx.bus.emit('game:nearMiss', { trafficId: 0, gap: 0.4, combo: 3 }));

  const hud = createHud(root, ctx, preferences, params.hud, calm);
  // Screenshots and the self-driving demo have no menus.
  const scripted = params.autodrive || params.t !== null || params.hud === 'speed';
  const shipped = mock ? mock.mockShipped : SHIPPED;
  const changed = () => {
    applyMotion();
    hud.relabel();
    usePreferences(ctx.settings, preferences, location.search);
  };
  // Scripts that drive the browser draw in software on some machines, and their menus and pictures are to stay as they are.
  const chip = { name: chipName(gpu), slow: navigator.webdriver ? null : slowChip(gpu) };
  const actions = mock ? mock.mockActions(game.actions) : game.actions;
  const menus = scripted ? null : createMenus(ctx, vehicles, root, { view, actions }, preferences, shipped, calm, changed, chip, online, autoQuality, shown);
  const nowPlaying = scripted ? null : createNowPlaying(root, preferences, view, actions);

  const frameRate = scripted || navigator.webdriver ? null : createFrameRate(root, preferences, ctx.uniforms.uResolution.value,
    document.querySelector<HTMLCanvasElement>('#view')!, chip.name, () => Boolean(view.photo || view.replay));

  // Screenshots keep the standard car.
  if (!scripted) vehicles.applyConfig(game.view.garage.config);

  return {
    update(frame) {
      const { sim } = frame;
      mock?.mockSim(sim);
      menus?.update(frame);
      hud.update(sim, view.session, !menus?.open, menus?.onPad ?? false);
      nowPlaying?.update(performance.now() / 1000, menus?.open ?? false);
    },
    drawn: (now) => frameRate?.drawn(now),
  };
}
