import { toStage } from '../core/stages';
import type { GameContext, GameModule } from '../core/types';
import { createAudio, type Volumes } from './audio';
import { updateChaseCamera } from './chaseCamera';
import { Input } from './controls';
import { createHud } from './hud';
import { Simulation } from './simulation';
import { createSparks } from './sparks';
import { createTunePanel } from './tunePanel';

export function createGame(ctx: GameContext, hudRoot: HTMLElement): GameModule {
  const { params, bus, stage } = ctx;
  // The road is wet from stage 3 on, and grips accordingly.
  const road = { wet: 0, puddleAt: (x: number, s: number) => ctx.wetness.puddleAt(x, s) };
  const sim = new Simulation(params.seed, bus, road);
  const query = new URLSearchParams(location.search);
  const held = Number(query.get('speed'));
  if (held > 0) sim.heldSpeed = held / 3.6;
  const scripted = params.autodrive || params.t !== null;
  if (scripted) sim.mode = 'playing';
  const volumes: Volumes = { master: 0.8, engine: 0.8, effects: 0.8, ambience: 0.8, music: 0.6 };
  const weather = { rain: 0, puddle: 0 };
  const updateAudio = createAudio(ctx, () => volumes, () => {
    weather.rain = ctx.uniforms.uRain.value;
    weather.puddle = ctx.uniforms.uWetness.value * ctx.wetness.puddleAt(sim.player.x, sim.player.s);
    return weather;
  });
  const updateSparks = createSparks(ctx);
  const updateHud = createHud(hudRoot, params.hud);

  const input = new Input(window, (code) => {
    const digit = /^Digit([0-6])$/.exec(code);
    if (digit) stage.request(toStage(Number(digit[1])));
    else if ((code === 'Enter' || code === 'PadStart') && sim.mode === 'menu') {
      sim.reset(params.seed);
      sim.mode = 'playing';
      bus.emit('game:started', {});
    } else if (code === 'KeyP' || code === 'PadStart') {
      if (sim.mode === 'playing') sim.mode = 'paused';
      else if (sim.mode === 'paused') sim.mode = 'playing';
    }
  });

  const degrees = (radians: number) => ((radians * 180) / Math.PI).toFixed(1);
  const updatePanel = query.get('tune') === '1'
    ? createTunePanel(() => {
        const p = sim.player;
        return [
          `slip ${degrees(p.slip)}  heading ${degrees(-p.yaw)}  pods ${degrees(p.podSteer)}`,
          `roll ${degrees(p.roll)}  pitch ${degrees(p.pitch)}  heave ${(p.bob * 100).toFixed(1)} cm`,
          `accel ${(sim.dynamics.accel / 9.81).toFixed(2)} g  sideways ${sim.dynamics.vx.toFixed(1)} m/s`,
          `boost ${Math.round(p.boostCharge * 100)} %`,
        ].join('\n');
      })
    : () => {};

  return {
    sim,
    step(dt) {
      road.wet = stage.current >= 3 ? 1 : 0;
      sim.step(dt, input.controls, params.autodrive);
    },
    update(frame) {
      input.poll();
      updateChaseCamera(ctx, frame, sim.camera);
      updateSparks(frame);
      updateAudio(frame);
      updatePanel();
      updateHud(sim, stage.current);
    },
    reset(seed) {
      sim.reset(seed);
      if (scripted) sim.mode = 'playing';
      bus.emit('game:reset', { seed });
    },
  };
}
