import type { Preferences } from '../core/preferences';
import type { FrameInfo, GameContext, VehiclesModule } from '../core/types';
import { usePreferences } from '../core/settings';
import { SHIPPED, type GameUi } from '../core/ui';
import { createHud } from './hud';
import { createMenus } from './menus';
import { mockActions, mockShipped, mockSim, mockView } from './mock';
import './ui.css';

export interface UiModule {
  /** Once per rendered frame, after the game. */
  update(frame: FrameInfo): void;
}

const prefersCalm = matchMedia('(prefers-reduced-motion: reduce)');

export function createUi(ctx: GameContext, root: HTMLElement, game: GameUi, vehicles: VehiclesModule, preferences: Preferences): UiModule {
  const { params } = ctx;
  if (params.hud === 'off') return { update() {} };
  const mocked = import.meta.env.DEV && new URLSearchParams(location.search).get('mock') === '1';
  const view = mocked ? mockView(game.view) : game.view;

  const calm = () => (preferences.reducedMotion === 'system' ? prefersCalm.matches : preferences.reducedMotion === 'on');
  const applyMotion = () => document.documentElement.toggleAttribute('data-calm', calm());
  applyMotion();
  prefersCalm.addEventListener('change', applyMotion);

  // Lets the design script show a near miss without having to drive one.
  if (mocked) window.addEventListener('keydown', (e) => e.code === 'F8' && ctx.bus.emit('game:nearMiss', { trafficId: 0, gap: 0.4, combo: 3 }));

  const hud = createHud(root, ctx, preferences, params.hud, calm);
  // Screenshots and the self-driving demo have no menus.
  const scripted = params.autodrive || params.t !== null || params.hud === 'speed';
  const shipped = mocked ? mockShipped : SHIPPED;
  const changed = () => {
    applyMotion();
    hud.relabel();
    usePreferences(ctx.settings, preferences, location.search);
  };
  const menus = scripted ? null : createMenus(ctx, vehicles, root, { view, actions: mocked ? mockActions(game.actions) : game.actions }, preferences, shipped, calm, changed);

  // Screenshots keep the standard car.
  if (!scripted) vehicles.applyConfig(game.view.garage.config);

  return {
    update(frame) {
      const { sim } = frame;
      if (mocked) mockSim(sim);
      menus?.update(frame);
      hud.update(sim, view.session, !menus?.open, menus?.onPad ?? false);
    },
  };
}
