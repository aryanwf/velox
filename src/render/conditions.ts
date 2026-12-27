import { Color, Vector3 } from 'three';
import { createEnvironment, type MapEnvironment } from '../core/environment';
import type { GraphicsSettings, TimeOfDay, Weather } from '../core/settings';
import type { Stage } from '../core/stages';
import { HAZE, STAGE_LOOKS, type StageLook } from './looks';

/** The city at night. Rain is the standard look, and the looks in looks.ts are made for it. */
const NIGHTS: Readonly<Record<Weather, StageLook>> = {
  clear: {
    ...HAZE, skyTop: 0x0a0e28, skyHorizon: 0x24264a, cover: 0.2, stars: 1, rain: 0, ripple: 0, wetness: 0, reflection: 0,
    haze: 0.0022, mist: 0.0014, scatter: 0.0011, exposure: 0.62, grade: 'clearNight',
  },
  drizzle: { ...HAZE, rain: 0.4, ripple: 0.55, wetness: 0.85, haze: 0.0042, mist: 0.0047, scatter: 0.0018, exposure: 0.62 },
  rain: { ...HAZE, exposure: 0.61 },
  storm: { ...HAZE, skyTop: 0x0c1022, skyHorizon: 0x23243c, rain: 1.6, haze: 0.0066, mist: 0.0107, scatter: 0.0023, exposure: 0.6 },
};

type Rgb = readonly [number, number, number];

/** The city with a sun. Colours are linear light. */
interface Daylight {
  /** Where the sun stands on the map: heading and height in degrees. Near the line of the street, or no light would reach it. */
  readonly at: readonly [heading: number, height: number];
  readonly sun: Rgb;
  readonly power: number;
  readonly ambient: number;
  readonly fog: Rgb;
  readonly density: number;
  readonly top: number;
  readonly horizon: number;
  readonly exposure: number;
  readonly night: number;
  readonly grade: StageLook['grade'];
}

const DAYLIGHT: Readonly<Record<Exclude<TimeOfDay, 'night'>, Daylight>> = {
  dawn: {
    at: [4, 12], sun: [1, 0.7, 0.46], power: 8, ambient: 4, fog: [0.42, 0.4, 0.45], density: 0.0032,
    top: 0x3d5878, horizon: 0xc9a994, exposure: 0.95, night: 0.2, grade: 'goldenHour',
  },
  day: {
    at: [12, 48], sun: [1, 0.95, 0.86], power: 7.5, ambient: 6, fog: [0.5, 0.6, 0.72], density: 0.0016,
    top: 0x3f74b4, horizon: 0xb4c8da, exposure: 0.78, night: 0, grade: 'day',
  },
  dusk: {
    at: [-3, 8], sun: [1, 0.5, 0.26], power: 4.5, ambient: 1.2, fog: [0.22, 0.17, 0.19], density: 0.0036,
    top: 0x1f3152, horizon: 0xb0694f, exposure: 0.8, night: 0.8, grade: 'dusk',
  },
};

/** What clouds and rain do to a day: share of the sun left, cover, wetness, rain. */
const WEATHERS: Readonly<Record<Weather, readonly [sun: number, cover: number, wetness: number, rain: number]>> = {
  clear: [1, 0.35, 0, 0],
  drizzle: [0.25, 0.8, 0.75, 0.4],
  rain: [0.07, 1, 1, 1],
  storm: [0.02, 1, 1, 1.6],
};

/** A clear sky's colour under this much cloud: as bright, but without its blue or red. */
function overcast(colour: number, grey: number): number {
  const c = new Color(colour);
  const light = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return c.lerp(new Color(0.94, 1, 1.05).multiplyScalar(light), 0.85 * grey).getHex();
}

/** Weather and time of day in the city, from the player's settings. The other maps bring their own. */
export class CityConditions {
  /** Null at night, when the looks are enough. */
  environment: MapEnvironment | null = null;
  private night: StageLook = NIGHTS.rain;
  private now = '';
  private readonly sunAt = new Vector3();

  /** Returns true when the conditions have changed. `heading` is that of the road at the player. */
  update(settings: GraphicsSettings, heading: number): boolean {
    const { weather, timeOfDay } = settings;
    const changed = this.now !== weather + timeOfDay;
    if (changed) {
      this.now = weather + timeOfDay;
      this.night = NIGHTS[weather];
      this.environment = timeOfDay === 'night' ? null : this.daylight(DAYLIGHT[timeOfDay], weather);
    }
    if (this.environment) {
      // The road is always straight ahead at the player, so the sun turns the other way.
      const { x, y, z } = this.sunAt;
      const sin = Math.sin(heading);
      const cos = Math.cos(heading);
      this.environment.sun.direction.set(x * cos + z * sin, y, z * cos - x * sin);
    }
    return changed;
  }

  look(stage: Stage): StageLook {
    return stage === 6 ? this.night : STAGE_LOOKS[stage];
  }

  private daylight(d: Daylight, weather: Weather): MapEnvironment {
    const [sun, cover, wetness, rain] = WEATHERS[weather];
    const radians = Math.PI / 180;
    const [at, up] = [d.at[0] * radians, d.at[1] * radians];
    this.sunAt.set(Math.sin(at) * Math.cos(up), Math.sin(up), -Math.cos(at) * Math.cos(up));
    // Under clouds the light comes from everywhere, there is less of it, and lamps come on.
    const grey = 1 - sun;
    const night = Math.min(1, d.night + grey * 0.3);
    this.night = {
      ...NIGHTS[weather], skyTop: overcast(d.top, grey), skyHorizon: overcast(d.horizon, grey), cover, stars: 0, lift: [0, 0, 0],
      // The lamps are dimmed by the environment below.
      lamps: 1,
    };
    const colour = (rgb: Rgb, by: number) => new Color(...rgb).lerp(new Color(0.5, 0.52, 0.54).multiplyScalar(rgb[1] * 1.6), grey * 0.6).multiplyScalar(by);
    const environment = createEnvironment({
      lightIntensity: d.ambient * (1 - 0.1 * grey),
      exposure: d.exposure,
      grade: rain >= 1 ? 'dusk' : d.grade,
      night,
      wetness,
      mirrorY: wetness > 0 ? 0 : null,
      precipitation: { kind: rain > 0 ? 'rain' : 'none', amount: rain },
      haze: { haze: d.density * (1 + 1.2 * grey), mist: 0.003 * rain, scatter: 0.0016 * night },
      shadows: { reach: [50, 190], mapSize: 2048, softness: 0.14 },
    });
    environment.sun.color.setRGB(...d.sun);
    environment.sun.intensity = d.power * sun;
    environment.sun.shafts = 0.12 * sun;
    environment.fog.color.copy(colour(d.fog, 1 - 0.25 * grey));
    environment.fog.sunColor.setRGB(...d.sun).multiplyScalar(0.3 + 0.7 * sun).lerp(environment.fog.color, 0.35);
    environment.fog.density = d.density * 0.4;
    return environment;
  }
}
