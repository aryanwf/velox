import { gritShare } from '../core/motorway';
import { CAMERA_VIEWS, savePreferences, type CameraView } from '../core/preferences';
import { roadCondition } from '../core/roadCondition';
import type { GameContext, GameModule } from '../core/types';
import { createAudio } from './audio';
import { assistLevels } from './car/aids';
import { NOSE, updateCamera } from './chaseCamera';
import { FollowingRoom, tooLong } from './followRoom';
import { Input, neutral } from './controls';
import { createFinishLine } from './finishLine';
import { LookAround } from './lookAround';
import { createSession } from './session';
import { roomAtNose } from './noseRoom';
import { placeRoadside } from './roadside';
import { PhotoCamera, savePicture } from './photo';
import { Simulation } from './simulation';
import { TrackSurface } from './surface';
import { createTunePanel } from './tunePanel';

export function createGame(ctx: GameContext): GameModule {
  const { params, bus, stage } = ctx;
  const road = new TrackSurface(ctx.track, (x, s) => ctx.wetness.puddleAt(x, s));
  /** Read once per run, so that nothing changes the grip on the way. The first two stages have no rain yet. */
  const setRoad = () => (road.condition = roadCondition(ctx.track.map, stage.current >= 3 ? ctx.settings.weather : 'clear'));
  setRoad();
  const sim = new Simulation(params.seed, bus, road, params.start);
  const query = new URLSearchParams(location.search);
  const held = Number(query.get('speed'));
  if (held > 0) sim.heldSpeed = held / 3.6;
  const scripted = params.autodrive || params.t !== null;
  if (scripted) sim.mode = 'playing';
  else sim.opponentsLine(ctx.track);
  const weather = { rain: 0, puddle: 0, grit: 0 };
  const audio = createAudio(ctx, () => ctx.preferences.volume, () => {
    weather.rain = ctx.uniforms.uRain.value;
    weather.puddle = ctx.uniforms.uWetness.value * ctx.wetness.puddleAt(sim.player.x, sim.player.s);
    weather.grit = gritShare(ctx.track, sim.player.s, sim.player.x, sim.dynamics.halfWidth);
    return weather;
  }, () => session.view);
  const placeFinish = createFinishLine(ctx);
  const session = createSession(ctx, sim, setRoad, audio.music);

  // Pausing and starting are up to the menus in src/ui/.
  const input = new Input(window, ctx.preferences);
  const nobody = neutral();
  const looking = new LookAround(window);
  const following = new FollowingRoom();
  /** Where the car was in the last frame. */
  let followed = 0;
  const photo = new PhotoCamera(window, session.photoCamera);
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!;

  const degrees = (radians: number) => ((radians * 180) / Math.PI).toFixed(1);
  /** A short tick in the controller for a cone, handed on with the next frame. */
  let tick = 0;
  bus.on('game:cone', ({ player }) => {
    if (player) tick = 0.35;
  });
  const updatePanel = import.meta.env.DEV && query.get('tune') === '1'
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
    online: session.online,
    step(dt, still) {
      // Online nothing holds the race, not even a look into the garage.
      if (session.online.live) still = false;
      sim.assists = assistLevels(ctx.preferences.assists);
      if (!still && session.replaying(dt)) return input.read();
      if (!still && !scripted && session.rewinding(input.holds('rewind'))) return input.read();
      sim.step(dt, session.idle ? nobody : input.controls, params.autodrive, still);
      input.read();
      if (!still) session.step(dt);
    },
    update(frame) {
      input.poll();
      const playing = sim.mode === 'playing' && !scripted;
      const { replay } = session.view;
      const pressed = input.took('camera');
      if (pressed && replay) session.actions.nextReplayCamera!();
      if (pressed && playing) {
        const { preferences } = ctx;
        preferences.cameraView = CAMERA_VIEWS[(CAMERA_VIEWS.indexOf(preferences.cameraView) + 1) % CAMERA_VIEWS.length]!;
        savePreferences(preferences);
      }
      if (!scripted) looking.update(frame.time, input.look.x, input.look.y, playing && Math.abs(sim.player.speed) > 4);
      if (session.view.photo && !photo.active) {
        // From behind is what everybody has just seen.
        if (Math.abs(looking.yaw) < 0.2) looking.yaw = 0.65;
      }
      photo.active = session.view.photo === true;
      // Behind the menus the car is always seen from outside.
      const watched = replay && replay.camera !== 'roadside' ? (replay.camera as CameraView) : 'chase';
      const view = playing || sim.mode === 'paused' ? ctx.preferences.cameraView : watched;
      if (photo.active) {
        photo.place(ctx, frame, looking.yaw, looking.lift, sim.dynamics, sim.obstacles);
        if (session.shot()) savePicture(canvas);
      } else if (replay?.camera === 'roadside') placeRoadside(ctx, frame, session.passes);
      else {
        const { dynamics } = sim;
        // The camera sits just in front of the nose, and would end up inside the car that is being pushed.
        const retreat = view === 'bumper' ? roomAtNose(ctx.track, dynamics, sim.everybody, dynamics.halfLength + NOSE) : 0;
        // Put somewhere else, as by a restart: nothing to come back from calmly.
        if (Math.abs(dynamics.s - followed) > 30) following.reset();
        followed = dynamics.s;
        const room = (turn: number, arm: number, height: number) => following.update(frame.dt, tooLong(ctx.track, dynamics, sim.obstacles, turn, arm, height));
        updateCamera(ctx, frame, sim.camera, comfort(), { view, retreat, room, model: session.model, drop: session.drop, yaw: looking.yaw, lift: looking.lift, back: playing && input.holds('lookBack') });
      }
      placeFinish(session.finish);
      audio.update(frame);
      if (sim.mode === 'playing') {
        const { wheels, damageFlash, brake, throttle } = sim.player;
        const slide = (a: number, b: number) => Math.max(wheels[a]!.slip, wheels[b]!.slip);
        // The triggers tremble when the brakes or the driven wheels are at their limit.
        input.rumble(damageFlash ** 2, Math.max(tick, 0.35 * slide(0, 2)), sim.dynamics.aids.absActive ? 0.5 * brake : 0, 0.45 * throttle * slide(2, 3));
        tick = 0;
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
