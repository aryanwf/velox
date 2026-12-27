import { Vector3 } from 'three';
import { createEnvironment, type GradeName, type MapEnvironment } from '../../core/environment';
import type { HighwayUniforms } from './glsl';
import type { HighwaySky } from './sky';

type Rgb = readonly [number, number, number];

/** All colours are linear light. */
interface Weather {
  readonly top: Rgb;
  readonly horizon: Rgb;
  readonly cloud: Rgb;
  /** 0 clear .. 1 overcast. */
  readonly cover: number;
  readonly stars: number;
  /** Where the light comes from on the map: heading and height in degrees. It is the moon at night. */
  readonly sunAt: readonly [heading: number, height: number];
  readonly sun: Rgb;
  readonly sunPower: number;
  /** Brightness of the disc and of the glow around it. */
  readonly disc: number;
  readonly ambient: number;
  readonly fog: Rgb;
  readonly fogDensity: number;
  readonly exposure: number;
  readonly night: number;
  readonly grade: GradeName;
  readonly snowfall: number;
  /** Metres ahead that each shadow map reaches. Left out: no shadows, as at night, when the moon is too weak. */
  readonly shadowReach?: readonly number[];
}

const CLOUDY_NIGHT: Weather = {
  top: [0.014, 0.016, 0.046], horizon: [0.066, 0.06, 0.112], cloud: [0.07, 0.062, 0.092], cover: 0.5, stars: 1,
  // A low moon behind the cloud, ahead and to the right of the start.
  sunAt: [24, 13], sun: [0.78, 0.78, 1], sunPower: 0.26, disc: 0.32, ambient: 0.32,
  fog: [0.052, 0.05, 0.094], fogDensity: 0.00075, exposure: 1, night: 1, grade: 'clearNight', snowfall: 0.3,
};

export const WEATHERS = {
  cloudyNight: CLOUDY_NIGHT,
  clearNight: {
    ...CLOUDY_NIGHT, top: [0.009, 0.009, 0.034], horizon: [0.056, 0.046, 0.1], cover: 0.12, sunPower: 0.4, disc: 0.5,
    fog: [0.04, 0.036, 0.078], fogDensity: 0.00045, snowfall: 0,
  },
  dusk: {
    top: [0.045, 0.085, 0.2], horizon: [0.62, 0.3, 0.17], cloud: [0.3, 0.17, 0.19], cover: 0.45, stars: 0.12,
    sunAt: [35, 3], sun: [1, 0.5, 0.26], sunPower: 1.1, disc: 1.4, ambient: 1,
    fog: [0.25, 0.19, 0.21], fogDensity: 0.0006, exposure: 0.95, night: 0.7, grade: 'dusk', snowfall: 0, shadowReach: [60, 500],
  },
  day: {
    top: [0.13, 0.29, 0.62], horizon: [0.62, 0.74, 0.88], cloud: [0.86, 0.89, 0.94], cover: 0.42, stars: 0,
    sunAt: [35, 21], sun: [1, 0.92, 0.8], sunPower: 3, disc: 9, ambient: 1.15,
    fog: [0.6, 0.71, 0.84], fogDensity: 0.0004, exposure: 0.75, night: 0, grade: 'day', snowfall: 0, shadowReach: [60, 500],
  },
} as const satisfies Record<string, Weather>;

export type WeatherName = keyof typeof WEATHERS;

export const weatherNamed = (name: string | null): WeatherName => (name !== null && name in WEATHERS ? (name as WeatherName) : 'cloudyNight');

/** Sets the sky, the lamps and render's profile. `turn` keeps sun and sky in place while the road turns. */
export function createLight(name: WeatherName, sky: HighwaySky, uniforms: HighwayUniforms): { readonly environment: MapEnvironment; turn(heading: number): void } {
  const w: Weather = WEATHERS[name];
  const radians = Math.PI / 180;
  const [at, up] = [w.sunAt[0] * radians, w.sunAt[1] * radians];
  // On the map: heading 0 is -Z and grows clockwise, as for the track.
  const onMap = new Vector3(Math.sin(at) * Math.cos(up), Math.sin(up), -Math.cos(at) * Math.cos(up));

  sky.top.setRGB(...w.top);
  sky.horizon.setRGB(...w.horizon);
  sky.cloud.setRGB(...w.cloud);
  sky.cover.value = w.cover;
  sky.stars.value = w.stars;
  sky.sun.copy(onMap);
  sky.sunColor.setRGB(...w.sun).multiplyScalar(w.disc);
  sky.daylight.value = 1 - w.night;
  // Lamps come on well before it is dark.
  uniforms.uHwLamps.value = Math.min(1, w.night * 1.3);

  const environment = createEnvironment({
    sky: sky.mesh, lightIntensity: w.ambient, exposure: w.exposure, grade: w.grade, night: w.night,
    shadows: w.shadowReach ? { reach: w.shadowReach, mapSize: 2048, softness: name === 'dusk' ? 0.35 : 0.15 } : null,
    // Only the cones under the lamps. Haze grows without limit below the road, and the river valley lies 34 m down.
    haze: { haze: 0, mist: 0, scatter: 0.0008 },
    precipitation: { kind: w.snowfall > 0 ? 'snow' : 'none', amount: w.snowfall },
  });
  environment.sun.color.setRGB(...w.sun);
  environment.sun.intensity = w.sunPower;
  environment.fog.color.setRGB(...w.fog);
  environment.fog.sunColor.setRGB(...w.sun);
  environment.fog.density = w.fogDensity;

  return {
    environment,
    turn(heading) {
      sky.turn(heading);
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      environment.sun.direction.set(onMap.x * cos + onMap.z * sin, onMap.y, onMap.z * cos - onMap.x * sin);
    },
  };
}
