import type { GameContext, GameModule } from '../core/types';
import { createAudio } from './audio';
import { updateChaseCamera } from './chaseCamera';
import { Input } from './controls';
import { createFinishLine } from './finishLine';
import { createSession } from './session';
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
  const weather = { rain: 0, puddle: 0 };
  const updateAudio = createAudio(ctx, () => ctx.preferences.volume, () => {
    weather.rain = ctx.uniforms.uRain.value;
    weather.puddle = ctx.uniforms.uWetness.value * ctx.wetness.puddleAt(sim.player.x, sim.player.s);
    return weather;
  });
  const placeFinish = createFinishLine(ctx);
  const updateSparks = createSparks(ctx);
  const updateHud = createHud(hudRoot, params.hud);
  const session = createSession(ctx, sim);

  const input = new Input(window, ctx.preferences, (press) => {
    if (press === 'pause') {
      if (sim.mode === 'playing') session.actions.pause();
      else if (sim.mode === 'paused') session.actions.resume();
      else if (input.usingPad && sim.mode === 'menu') session.actions.start('free');
    } else if (sim.mode === 'menu') session.actions.start('free');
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

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const comfort = () => {
    const { reducedMotion, cameraShake, fovEffect } = ctx.preferences;
    const reduce = reducedMotion === 'on' || (reducedMotion === 'system' && calm.matches);
    return { shake: reduce ? 0 : cameraShake, fov: reduce ? fovEffect * 0.4 : fovEffect };
  };

  return {
    sim,
    ui: session,
    step(dt) {
      road.wet = stage.current >= 3 ? 1 : 0;
      sim.step(dt, input.controls, params.autodrive);
      session.step(dt);
    },
    update(frame) {
      input.poll();
      updateChaseCamera(ctx, frame, sim.camera, comfort());
      placeFinish(session.finish);
      updateSparks(frame);
      updateAudio(frame);
      updatePanel();
      updateHud(sim);
    },
    reset(seed) {
      sim.reset(seed);
      if (scripted) sim.mode = 'playing';
      bus.emit('game:reset', { seed });
    },
  };
}
