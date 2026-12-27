import { roadCondition } from '../core/roadCondition';
import type { GameContext, GameModule } from '../core/types';
import { createAudio } from './audio';
import { assistLevels } from './car/aids';
import { updateChaseCamera } from './chaseCamera';
import { Input } from './controls';
import { createFinishLine } from './finishLine';
import { createSession } from './session';
import { Simulation } from './simulation';
import { createSparks } from './sparks';
import { TrackSurface } from './surface';
import { createTunePanel } from './tunePanel';

export function createGame(ctx: GameContext): GameModule {
  const { params, bus, stage } = ctx;
  const road = new TrackSurface(ctx.track, (x, s) => ctx.wetness.puddleAt(x, s));
  /** Read once per run, so that nothing changes the grip on the way. The first two stages of the reel have no rain yet. */
  const setRoad = () => (road.condition = roadCondition(ctx.track.map, stage.current >= 3 ? ctx.settings.weather : 'clear'));
  setRoad();
  const sim = new Simulation(params.seed, bus, road, params.start);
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
  const session = createSession(ctx, sim, setRoad);

  // Pausing and starting are up to the menus in src/ui/.
  const input = new Input(window, ctx.preferences);

  const degrees = (radians: number) => ((radians * 180) / Math.PI).toFixed(1);
  const updatePanel = query.get('tune') === '1'
    ? createTunePanel(() => {
        const p = sim.player;
        const wheels = p.wheels.map((w) => `${w.load.toFixed(2)}${w.slip > 0.3 ? '*' : ' '}`);
        const { aids } = sim.dynamics;
        return [
          `gear ${p.gear}  ${Math.round(p.rpm)} rpm  ${aids.absActive ? 'ABS' : ''}${aids.tractionActive ? ' TC' : ''}`,
          `${(sim.dynamics.accel / 9.81).toFixed(2)} g along  ${(sim.dynamics.lateral / 9.81).toFixed(2)} g across`,
          `slip ${degrees(p.slip)}  wheels ${degrees(p.podSteer)}  roll ${degrees(p.roll)}  pitch ${degrees(p.pitch)}`,
          `load  front ${wheels[0]} ${wheels[1]}  rear ${wheels[2]} ${wheels[3]}  * slides`,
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
    step(dt, still) {
      sim.assists = assistLevels(ctx.preferences.assists);
      sim.step(dt, input.controls, params.autodrive, still);
      input.read();
      if (!still) session.step(dt);
    },
    update(frame) {
      input.poll();
      updateChaseCamera(ctx, frame, sim.camera, comfort());
      placeFinish(session.finish);
      updateSparks(frame);
      updateAudio(frame);
      if (sim.mode === 'playing') {
        const { wheels, damageFlash, brake, throttle } = sim.player;
        const slide = (a: number, b: number) => Math.max(wheels[a]!.slip, wheels[b]!.slip);
        // The triggers tremble when the brakes or the driven wheels are at their limit.
        input.rumble(damageFlash ** 2, 0.35 * slide(0, 2), sim.dynamics.aids.absActive ? 0.5 * brake : 0, 0.45 * throttle * slide(2, 3));
      }
      updatePanel();
    },
    reset(seed) {
      setRoad();
      sim.reset(seed);
      if (scripted) sim.mode = 'playing';
      bus.emit('game:reset', { seed });
    },
  };
}
