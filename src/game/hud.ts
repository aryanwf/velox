import { STAGE_LABELS, type Stage } from '../core/stages';
import type { HudMode } from '../core/params';
import type { SimState } from '../core/types';

const CSS = `
.nsr-hud { font-family: 'Segoe UI', system-ui, sans-serif; color: #fff; text-shadow: 0 2px 8px #000a; }
.nsr-hud > div { position: absolute; }
.nsr-speed { left: 9%; bottom: 14%; font-weight: 700; font-size: 4.4vh; font-variant-numeric: tabular-nums; }
.nsr-speed small { font-size: 2.2vh; margin-left: .3em; }
.nsr-stage { left: 4vmin; top: 4vmin; font-size: 2.6vmin; font-weight: 600; }
.nsr-score { right: 4vmin; top: 4vmin; font-size: 2.6vmin; font-variant-numeric: tabular-nums; text-align: right; }
.nsr-prompt { left: 0; right: 0; top: 22%; text-align: center; font-size: 3vmin; }
`;

export function createHud(root: HTMLElement, mode: HudMode): (sim: SimState, stage: Stage) => void {
  root.hidden = mode === 'off';
  if (mode === 'off') return () => {};
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  root.className = 'nsr-hud';
  const block = (name: string) => {
    const el = document.createElement('div');
    el.className = name;
    root.append(el);
    return el;
  };
  const speed = block('nsr-speed');
  const value = document.createElement('span');
  const unit = document.createElement('small');
  unit.textContent = 'km/h';
  speed.append(value, unit);
  const stageLabel = block('nsr-stage');
  const score = block('nsr-score');
  const prompt = block('nsr-prompt');

  const set = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text;
  };
  return (sim, stage) => {
    set(value, String(Math.round(Math.abs(sim.player.speed) * 3.6)));
    if (mode === 'speed') return;
    set(stageLabel, stage === 0 ? STAGE_LABELS[0] : `${stage}/6 ${STAGE_LABELS[stage]}`);
    set(score, `${Math.floor(sim.score)}${sim.combo > 1 ? `  x${sim.combo}` : ''}`);
    set(
      prompt,
      sim.mode === 'menu'
        ? 'Enter to drive. Arrows or WASD drive, Space slides, Shift boosts, R resets the car, 0-6 changes the stage, P pauses.'
        : sim.mode === 'paused'
          ? 'Paused. P to continue.'
          : '',
    );
  };
}
