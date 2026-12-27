import { createEnvironment, type GradeName } from '../../core/environment';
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
}

/** The sun stands a little right of where the route ends, just above the mountains. */
const EVENING: Hour = {
  turn: 0.36, height: 0.17, light: [1, 0.66, 0.38], power: 7.5, shafts: 0.12, glow: [1, 0.72, 0.52],
  sky: 1.2, skyLight: [0.3, 0.36, 0.5], air: [0.3, 0.37, 0.52], airSun: [0.82, 0.66, 0.54], density: 0.0014,
  exposure: 0.55, grade: 'goldenHour', night: 0,
};

/** Clear and cold. The moon stands high enough to light the road between the trees. */
const NIGHT: Hour = {
  turn: -0.55, height: 0.5, light: [0.68, 0.79, 1], power: 0.55, shafts: 0, glow: [0.6, 0.75, 1],
  sky: 0.07, skyLight: [0.02, 0.026, 0.04], air: [0.010, 0.0145, 0.025], airSun: [0.024, 0.031, 0.046], density: 0.0014,
  exposure: 1, grade: 'clearNight', night: 1,
};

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
  });
  const { direction } = environment.sun;
  sun.uSunDirection.value = sky.uniforms.uSun.value = direction;
  sky.uniforms.uAir.value = environment.fog.color;
  sky.uniforms.uAirSun.value = environment.fog.sunColor;

  let hour = EVENING;
  function set(next: Hour): void {
    hour = next;
    environment.sun.color.setRGB(...next.light);
    environment.sun.intensity = next.power;
    environment.sun.shafts = next.shafts;
    environment.fog.color.setRGB(...next.air);
    environment.fog.sunColor.setRGB(...next.airSun);
    environment.fog.density = next.density;
    environment.lightIntensity = next.sky;
    environment.exposure = next.exposure;
    environment.grade = next.grade;
    environment.night = next.night;
    sun.uGlowColor.value.setRGB(...next.glow);
    sky.uniforms.uSunLight.value.copy(environment.sun.color).multiplyScalar(next.power);
    sky.uniforms.uSkyLight.value.setRGB(...next.skyLight);
    sky.uniforms.uDark.value = next.night;
  }
  // Evening is this map's own time, unless someone asked for another.
  if (!new URLSearchParams(location.search).has('time')) ctx.settings.timeOfDay = 'dusk';
  set(EVENING);

  const movers = [
    createGround(ctx, field, sun, groundTextures),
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
      const wanted = ctx.settings.timeOfDay === 'night' ? NIGHT : EVENING;
      if (wanted !== hour) set(wanted);
      const turn = hour.turn - here.heading;
      direction.set(Math.sin(turn) * Math.cos(hour.height), Math.sin(hour.height), -Math.cos(turn) * Math.cos(hour.height));
      environment.skyTurn = -turn;
      sky.uniforms.uHeading.value = here.heading;
      environment.mirrorY = lake && s > lake.from - 260 && s < lake.to + 6 ? lake.height - here.height : null;
      for (const move of movers) move(s);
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
