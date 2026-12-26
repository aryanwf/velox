import type { Preferences } from '../core/preferences';
import type { FrameInfo, GameContext } from '../core/types';
import type { GameUi } from '../core/ui';
import { Flag, h } from './dom';
import { createHud } from './hud';
import { mockSim, mockView } from './mock';
import './ui.css';

export interface UiModule {
  /** Once per rendered frame, after the game. */
  update(frame: FrameInfo): void;
}

const prefersCalm = matchMedia('(prefers-reduced-motion: reduce)');

export function createUi(ctx: GameContext, root: HTMLElement, game: GameUi, preferences: Preferences): UiModule {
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
  const prompt = h('div', { class: 'prompt' });
  root.append(prompt);
  const noPrompt = new Flag(prompt, 'hidden');
  let last = '';

  return {
    update({ sim }) {
      if (mocked && sim.mode === 'playing') mockSim(sim);
      hud.update(sim, view.session, sim.mode === 'playing' || params.hud === 'speed');
      noPrompt.set(sim.mode === 'playing' || params.hud === 'speed');
      if (sim.mode === last) return;
      last = sim.mode;
      prompt.textContent = sim.mode === 'paused' ? 'Paused. P to continue.' : 'Enter to drive. Arrows or WASD drive, Space slides, Shift boosts, R resets the car, P pauses, M mutes.';
    },
  };
}
