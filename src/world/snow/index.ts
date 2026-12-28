import { createEnvironment, type GradeName } from '../../core/environment';
import { trackPoint } from '../../core/track';
import { lerpState, type GameContext, type WorldModule } from '../../core/types';
import { loadGeometry } from '../shared/batch';
import { createConifers, loadConifers } from '../shared/conifers';
import { SNOW_MODELS } from './assets';
import { SnowField } from './field';
import { planTrees } from './forest';
import { createBeacon } from './harbour';
import { createGround, loadGround } from './ground';
import { createSunUniforms } from './light';
import { createStopLights, planService } from './stopArea';
import { createRoadside } from './roadside';
import { createSky, loadSky, skyLight } from './sky';

// Loaded before anything is built, so the first frame is already complete.
const [groundTextures, skyTexture, conifers, roadside] = await Promise.all([loadGround(), loadSky(), loadConifers(), loadGeometry(SNOW_MODELS)]);

type Rgb = readonly [number, number, number];

interface Hour {
  /** Where the sun or the moon stands: turn from the first straight and height above the horizon, radians. */
  readonly turn: number;
  readonly height: number;
  readonly light: Rgb;
  readonly power: number;
  readonly shafts: number;
  /** Light that comes through needles and thin snow. */
  readonly glow: Rgb;
  /** Light of the whole sky: on materials, and as a colour on the mountains. */
  readonly sky: number;
  readonly skyLight: Rgb;
  readonly air: Rgb;
  readonly airSun: Rgb;
  readonly density: number;
  readonly exposure: number;
  readonly grade: GradeName;
  readonly night: number;
  /** 0 clear .. 1 a closed cover of cloud, and how much snow falls from it. */
  readonly cloud: number;
  readonly snowfall: number;
}

/** The last hour of a winter day: a copper sun low to the right of the route, under a teal sky that already turns cold. */
const EVENING: Hour = {
  turn: 0.58, height: 0.15, light: [1, 0.63, 0.4], power: 6.4, shafts: 0.06, glow: [1, 0.66, 0.44],
  sky: 1.15, skyLight: [0.24, 0.36, 0.45], air: [0.29, 0.41, 0.49], airSun: [0.74, 0.52, 0.41], density: 0.0008,
  exposure: 0.57, grade: 'snowEvening', night: 0, cloud: 0, snowfall: 0,
};

/** Clear and cold. The moon stands high enough to light the road between the trees. */
const NIGHT: Hour = {
  turn: -0.55, height: 0.5, light: [0.68, 0.79, 1], power: 0.55, shafts: 0, glow: [0.6, 0.75, 1],
  sky: 0.07, skyLight: [0.02, 0.026, 0.04], air: [0.010, 0.0145, 0.025], airSun: [0.024, 0.031, 0.046], density: 0.0014,
  exposure: 1, grade: 'clearNight', night: 1, cloud: 0, snowfall: 0,
};

/** A grey winter day: the sun is only a brighter patch, and the forest fades into the falling snow. */
const SNOWFALL: Hour = {
  turn: 0.36, height: 0.42, light: [1, 0.95, 0.9], power: 0.4, shafts: 0, glow: [0.95, 0.96, 1],
  sky: 1.15, skyLight: [0.4, 0.44, 0.51], air: [0.47, 0.51, 0.57], airSun: [0.56, 0.57, 0.6], density: 0.0058,
  exposure: 0.72, grade: 'day', night: 0, cloud: 1, snowfall: 1,
};

const HOURS: Readonly<Record<string, Hour>> = { evening: EVENING, night: NIGHT, snowfall: SNOWFALL };

export function createWorld(ctx: GameContext): WorldModule {
  const field = new SnowField(ctx.track, ctx.rng.fork('snow-field'));
  // From here on the physics feels the banks and the ice as well.
  ctx.track.relief = field.relief;
  const sun = createSunUniforms();
  const sky = createSky(ctx, skyTexture, field.uniforms.uSnowNoise);
  // Evening is this map's own time. Chosen in the menu, which loads the page with it.
  const hour = HOURS[new URLSearchParams(location.search).get('weather') ?? ''] ?? EVENING;
  const environment = createEnvironment({
    sky: sky.dome,
    light: skyLight(skyTexture, hour.cloud),
    shadows: { reach: [70, 260], mapSize: 2048, softness: 0.12 },
    precipitation: { kind: hour.snowfall > 0 ? 'snow' : 'none', amount: hour.snowfall },
  });
  const { direction } = environment.sun;
  sun.uSunDirection.value = sky.uniforms.uSun.value = direction;
  sky.uniforms.uAir.value = environment.fog.color;
  sky.uniforms.uAirSun.value = environment.fog.sunColor;

  environment.sun.color.setRGB(...hour.light);
  environment.sun.intensity = hour.power;
  environment.sun.shafts = hour.shafts;
  environment.fog.color.setRGB(...hour.air);
  environment.fog.sunColor.setRGB(...hour.airSun);
  environment.fog.density = hour.density;
  environment.lightIntensity = hour.sky;
  environment.exposure = hour.exposure;
  environment.grade = hour.grade;
  environment.night = hour.night;
  sun.uGlowColor.value.setRGB(...hour.glow);
  sky.uniforms.uSunLight.value.copy(environment.sun.color).multiplyScalar(hour.power);
  sky.uniforms.uSkyLight.value.setRGB(...hour.skyLight);
  sky.uniforms.uDark.value = hour.night;
  sky.uniforms.uCloud.value = hour.cloud;

  const movers = [
    createGround(ctx, field, sun, groundTextures),
    createConifers(ctx, conifers, planTrees(ctx, field), { glow: sun.uGlowColor, shadows: { reach: 230, sun: sun.uSunDirection } }),
    createRoadside(ctx, field, sun, roadside, hour),
  ];
  const lights = createStopLights(ctx, field, hour.night);
  const beacon = createBeacon(ctx, hour.night);
  const lake = findLake(ctx);
  environment.mirrorAhead = lake !== null;
  const here = trackPoint();

  return {
    parked: planService(ctx, field),
    stats: { chunks: 0 },
    environment,
    update(frame) {
      const { s } = lerpState(frame.sim.player, frame.alpha);
      ctx.track.sample(s, here);
      // The road is always straight ahead at the player, so the world around it turns the other way.
      const turn = hour.turn - here.heading;
      direction.set(Math.sin(turn) * Math.cos(hour.height), Math.sin(hour.height), -Math.cos(turn) * Math.cos(hour.height));
      environment.skyTurn = -turn;
      sky.uniforms.uHeading.value = here.heading;
      environment.mirrorY = lake && s > lake.from - 260 && s < lake.to + 6 ? lake.height - here.height : null;
      for (const move of movers) move(s);
      lights(s);
      beacon(s, frame.time);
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
