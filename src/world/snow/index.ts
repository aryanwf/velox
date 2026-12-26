import { Color } from 'three';
import { createEnvironment } from '../../core/environment';
import { trackPoint } from '../../core/track';
import { lerpState, type GameContext, type WorldModule } from '../../core/types';
import { loadGeometry } from '../shared/batch';
import { createConifers, loadConifers } from '../shared/conifers';
import { SNOW_MODELS } from './assets';
import { SnowField } from './field';
import { planTrees } from './forest';
import { createGround, loadGround } from './ground';
import { createSunUniforms } from './light';
import { createRoadside } from './roadside';
import { createSky, loadSky, skyLight } from './sky';
import { TyreTracks } from './tracks';

// Loaded before anything is built, so the first frame is already complete.
const [groundTextures, skyTexture, conifers, roadside] = await Promise.all([loadGround(), loadSky(), loadConifers(), loadGeometry(SNOW_MODELS)]);

/** Evening: the sun stands a little right of where the route ends, just above the mountains. Radians. */
const SUN_TURN = 0.36;
const SUN_HEIGHT = 0.17;

export function createWorld(ctx: GameContext): WorldModule {
  const field = new SnowField(ctx.track, ctx.rng.fork('snow-field'));
  // From here on the physics feels the banks and the ice as well.
  ctx.track.relief = field.relief;
  const sun = createSunUniforms();
  const sky = createSky(ctx, skyTexture, field.uniforms.uSnowNoise);
  const environment = createEnvironment({
    sky: sky.dome,
    light: skyLight(skyTexture),
    shadows: { reach: [70, 260], mapSize: 2048, softness: 0.12 },
    fog: { color: new Color(0.3, 0.37, 0.52), density: 0.0014, sunColor: new Color(0.82, 0.66, 0.54) },
    lightIntensity: 1.2,
    exposure: 0.55,
    grade: 'goldenHour',
  });
  const { direction } = environment.sun;
  environment.sun.color.setRGB(1, 0.66, 0.38);
  environment.sun.intensity = 7.5;
  sun.uSunDirection.value = sky.uniforms.uSun.value = direction;
  sky.uniforms.uSunLight.value.copy(environment.sun.color).multiplyScalar(environment.sun.intensity);
  sky.uniforms.uAir.value = environment.fog.color;
  sky.uniforms.uAirSun.value = environment.fog.sunColor;

  const tyres = new TyreTracks();
  const movers = [
    createGround(ctx, field, sun, groundTextures, tyres),
    createConifers(ctx, conifers, planTrees(ctx, field), { glow: sun.uGlowColor, shadows: { reach: 230, sun: sun.uSunDirection } }),
    createRoadside(ctx, field, sun, roadside),
  ];
  const lake = findLake(ctx);
  const here = trackPoint();

  return {
    parked: [],
    stats: { chunks: 0 },
    environment,
    update(frame) {
      const { s } = lerpState(frame.sim.player, frame.alpha);
      ctx.track.sample(s, here);
      // The road is always straight ahead at the player, so the world around it turns the other way.
      const turn = SUN_TURN - here.heading;
      direction.set(Math.sin(turn) * Math.cos(SUN_HEIGHT), Math.sin(SUN_HEIGHT), -Math.cos(turn) * Math.cos(SUN_HEIGHT));
      environment.skyTurn = -turn;
      sky.uniforms.uHeading.value = here.heading;
      environment.mirrorY = lake && s > lake.from - 260 && s < lake.to + 6 ? lake.height - here.height : null;
      for (const move of movers) move(s);
      tyres.update(frame);
    },
  };
}

function findLake({ track }: GameContext): { from: number; to: number; height: number } | null {
  let from = -1;
  for (let s = 0; s < track.length; s += 2) {
    const ice = track.segment(s).surface === 'ice';
    if (ice && from < 0) from = s;
    if (!ice && from >= 0) return { from, to: s, height: track.sample((from + s) / 2).height };
  }
  return null;
}
