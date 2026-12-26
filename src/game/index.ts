import { toStage } from '../core/stages';
import type { GameContext, GameModule } from '../core/types';
import { updateChaseCamera } from './chaseCamera';
import { Keyboard } from './controls';
import { createHud } from './hud';
import { Simulation } from './simulation';

export function createGame(ctx: GameContext, hudRoot: HTMLElement): GameModule {
  const { params, bus, stage } = ctx;
  const sim = new Simulation(params.seed, bus);
  const scripted = params.autodrive || params.t !== null;
  if (scripted) sim.mode = 'playing';
  const updateHud = createHud(hudRoot, params.hud);

  const keyboard = new Keyboard(window, (code) => {
    const digit = /^Digit([0-6])$/.exec(code);
    if (digit) stage.request(toStage(Number(digit[1])));
    else if (code === 'Enter' && sim.mode === 'menu') {
      sim.reset(params.seed);
      sim.mode = 'playing';
      bus.emit('game:started', {});
    } else if (code === 'KeyP') {
      if (sim.mode === 'playing') sim.mode = 'paused';
      else if (sim.mode === 'paused') sim.mode = 'playing';
    }
  });

  return {
    sim,
    step(dt) {
      sim.step(dt, keyboard.controls, params.autodrive);
    },
    update(frame) {
      updateChaseCamera(ctx, frame);
      updateHud(sim, stage.current);
    },
    reset(seed) {
      sim.reset(seed);
      if (scripted) sim.mode = 'playing';
      bus.emit('game:reset', { seed });
    },
  };
}
