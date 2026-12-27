import { InstancedBufferAttribute, type IUniform } from 'three';
import type { FrameInfo, GameContext } from '../core/types';
import { quadGeometry, type Particles } from './particles';
import type { Ground, GroundSampler } from './ground';
import type { StreetUniforms } from './surfaces';
import { MAX_VEHICLES, type VehicleBoxes } from './vehicleBoxes';

/** Per vehicle: fine droplets, then puffs of mist. */
const COUNTS = { low: [40, 14], medium: [110, 24], high: [260, 60], ultra: [420, 90] } as const;

/**
 * Water or snow thrown up by the tyres. Every particle is a function of time and the vehicle's place, so nothing is stored.
 * Its light comes from the captured street, so it turns blue under a blue sign and cream under a lamp.
 */
export function createSpray(ctx: GameContext, particles: Particles, boxes: VehicleBoxes, street: StreetUniforms, sample: GroundSampler): (frame: FrameInfo) => void {
  const rng = ctx.rng.fork('spray');
  const [droplets, puffs] = COUNTS[ctx.quality.name];
  const perVehicle = droplets + puffs;
  const count = perVehicle * MAX_VEHICLES;
  const grain = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const kind = i % perVehicle < droplets ? 0 : 1;
    grain.set([Math.floor(i / perVehicle) + kind * MAX_VEHICLES, rng.next(), rng.next(), rng.next()], i * 4);
  }
  const geometry = quadGeometry();
  geometry.setAttribute('grain', new InstancedBufferAttribute(grain, 4));
  const { uTime, uRain, uWetness, uPuddleMap } = ctx.uniforms;
  /** 0..1 water under each vehicle. */
  const wet = new Float32Array(MAX_VEHICLES);
  /** 0 water .. 1 snow under each vehicle. */
  const snow = new Float32Array(MAX_VEHICLES);
  const uFeel: IUniform<number> = { value: 0 };
  particles.add('spray', 1, geometry, {
    uniforms: {
      uTime, uRain, uWetness, uPuddleMap, uFeel,
      uStreetB: street.uStreetB,
      uPlace: { value: boxes.place },
      uBox: { value: boxes.size },
      uGroundY: { value: boxes.groundY },
      uWheels: { value: boxes.wheels },
      uWet: { value: wet },
      uSnow: { value: snow },
    },
    vertexShader: /* glsl */ `
      attribute vec4 grain;
      uniform float uTime;
      uniform float uFeel;
      uniform vec2 uResolution;
      uniform samplerCube uStreetB;
      uniform vec4 uPlace[${MAX_VEHICLES}];
      uniform vec4 uBox[${MAX_VEHICLES}];
      uniform float uGroundY[${MAX_VEHICLES}];
      uniform vec4 uWheels[${MAX_VEHICLES}];
      uniform float uWet[${MAX_VEHICLES}];
      uniform float uSnow[${MAX_VEHICLES}];
      varying vec2 vCorner;
      varying float vAlpha;
      varying vec3 vLight;
      varying float vMist;
      varying vec2 vWisp;
      varying float vSnow;

      vec3 turned(vec3 v, vec4 place) {
        return vec3(v.x * place.w + v.z * place.z, v.y, -v.x * place.z + v.z * place.w);
      }

      void main() {
        bool mist = grain.x > ${(MAX_VEHICLES - 0.5).toFixed(1)};
        int id = int(grain.x + 0.5) - (mist ? ${MAX_VEHICLES} : 0);
        vec4 place = uPlace[id];
        vec4 box = uBox[id];
        vec4 wheels = uWheels[id];
        bool hero = id == 0;
        float powder = uSnow[id];
        vSnow = powder;
        float speed = max(box.w, 0.0);
        float pace = clamp(speed / 55.0, 0.0, 1.5);
        float life = mist ? 0.5 + 0.4 * grain.z : 0.16 + 0.24 * grain.z;
        float clock = uTime / life + grain.y;
        float age = fract(clock);
        float seed = fract(grain.w + floor(clock) * 0.618);
        float other = fract(seed * 17.31);
        float t = age * life;
        float side = fract(grain.w * 31.0) < 0.5 ? -1.0 : 1.0;
        // The rear tyres throw the most.
        float axle = other < 0.75 ? wheels.z + 0.25 : wheels.y + 0.25;
        // Metres per second as seen from the car: outwards, up, and left behind.
        vec3 kick = mist
          ? vec3(side * (0.2 + 1.5 * seed) * pace, (0.25 + 0.75 * other) * pace, speed * (0.12 + 0.16 * seed))
          : vec3(side * (3.2 * seed * seed - 0.5) * pace, (0.7 + 3.4 * other * other) * pace, speed * (0.25 + 0.4 * seed));
        vec3 local = vec3(side * wheels.x + (seed - 0.5) * 0.3, mist ? 0.1 + 0.12 * powder : 0.05 + 0.25 * other * other, axle) + kick * t;
        // Snow comes off the tyre in a higher fan, and powder hangs in the air.
        local += vec3(side * 0.8 * seed, (mist ? 2.0 : 1.6) * other, 0.0) * pace * t * powder;
        if (!mist) local.y -= 4.9 * t * t;
        vec3 p = vec3(place.x, uGroundY[id], place.y) + turned(local, place);
        vec4 view = viewMatrix * vec4(p, 1.0);
        float far = -view.z;
        vCorner = vec2(position.x, position.y * 2.0 - 1.0);
        vMist = mist ? 1.0 : 0.0;
        vWisp = vec2(seed * 7.0, other * 5.0);

        // Light of the street on this side and above, very blurred.
        vec3 sky = textureLod(uStreetB, vec3(side * 0.8, 0.5, -0.35), 5.0).rgb + textureLod(uStreetB, vec3(side * 0.25, 0.45, -1.0), 4.0).rgb;
        vec3 tail = vec3(1.0, 0.16, 0.06) * exp(-3.0 * max(local.z - box.z, 0.0)) * smoothstep(-0.05, 0.3, local.z - box.z) * smoothstep(1.1, 0.3, abs(local.y - 0.5));
        vLight = min(sky, vec3(2.5)) * 0.9 + vec3(0.1, 0.105, 0.1) + tail * (hero ? 0.35 : 0.55);

        // Mist scatters what falls on it from all around, and most of all what shines through it towards the eye.
        if (mist) {
          vec3 through = textureLod(uStreetB, normalize(p - cameraPosition) + vec3(0.0, 0.12, 0.0), 3.0).rgb;
          vec3 around = textureLod(uStreetB, vec3(side * 0.4, 1.0, -0.3), 6.0).rgb;
          vLight = 0.6 * min(around, vec3(2.0)) + 0.3 * min(sky, vec3(3.0)) + 0.25 * min(through, vec3(3.0)) + tail * 0.25;
          // Thin water never gets as bright as the lamp behind it: many veils on top of each other would look like a beam.
          vLight /= 1.0 + 1.6 * max(vLight.r, max(vLight.g, vLight.b));
        }
        // White and rough, snow scatters everything that falls on it.
        vLight = mix(vLight, min(sky, vec3(3.0)) * 0.34 + vec3(0.03, 0.034, 0.04) + tail * 0.3, powder);
        float water = uWet[id] * mix(pace * pace, min(1.0, 1.4 * pace), powder);
        float fade = smoothstep(0.0, 0.1, age) * (1.0 - age);
        float seen = smoothstep(120.0, 45.0, far);
        if (mist) {
          // A veil torn off the tyre: long in the direction of travel, low, and a little wider the older it is.
          float width = (0.14 + 0.5 * age * (0.5 + seed)) * (1.0 + 0.7 * powder);
          float half_ = (0.35 + speed * 0.028 * (0.5 + age) * (0.6 + 0.8 * other)) * mix(1.0, 0.5, powder);
          vec3 back = turned(normalize(vec3(kick.x * 0.6, kick.y * 0.5, max(kick.z, 0.5))), place) * half_;
          vec4 a = projectionMatrix * viewMatrix * vec4(p - back, 1.0);
          vec4 b = projectionMatrix * viewMatrix * vec4(p + back, 1.0);
          // Near the eye the far end could lie behind it.
          if (min(a.w, b.w) < 0.5) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vec2 path = (b.xy / b.w - a.xy / a.w) * uResolution;
          float size = width * projectionMatrix[1][1] * uResolution.y;
          vec2 along = normalize(path + vec2(0.001, 0.0));
          vec4 clip = mix(a, b, position.y);
          clip.xy += (vec2(-along.y, along.x) * position.x + along * vCorner.y * 0.7) * size / uResolution;
          gl_Position = clip;
          // Seen from the end, many lie behind each other; close to the eye one alone would fill the picture.
          float thin = clamp(length(path) / (size / far) * 0.5, 0.35, 1.0) * smoothstep(1.2, 3.4, min(a.w, b.w));
          // Faster cars leave a longer veil, not a more solid one.
          vAlpha = min(water, 0.8) * fade * (1.0 - 0.5 * age) * seen * thin * (hero ? 0.75 - 0.15 * uFeel : 0.7) * (1.0 + 0.9 * powder);
        } else {
          // A streak along the path that the camera sees while its shutter is open.
          vec3 drift = turned(kick - vec3(0.0, 9.8 * t, 0.0), place) + vec3(0.0, 0.0, uBox[0].w - box.w);
          vec4 a = projectionMatrix * view;
          vec4 b = projectionMatrix * viewMatrix * vec4(p + drift * 0.0045, 1.0);
          vec2 along = normalize((b.xy / b.w - a.xy / a.w) * uResolution + vec2(0.001, 0.0));
          vec4 clip = mix(a, b, position.y);
          // Snow flies in clumps, a few of them as big as a fist.
          float width = (0.0025 + 0.004 * seed * seed + powder * (0.01 + 0.06 * pow(other, 5.0))) * projectionMatrix[1][1] * uResolution.y / max(clip.w, 0.1);
          float shown = max(width, 1.1);
          clip.xy += vec2(-along.y, along.x) * position.x * shown / uResolution * clip.w;
          gl_Position = clip;
          vAlpha = min(1.0, water * 1.6) * fade * seen * smoothstep(0.8, 1.8, far) * (width / shown) * mix(0.35 + 0.65 * other, 1.0, powder);
          // Drops are little lenses: some catch a lamp fully.
          vLight = mix(vLight, vec3(dot(vLight, vec3(0.33))), 0.55) * mix(1.1 + 1.6 * step(0.9, seed), 1.0, powder);
        }
        if (vAlpha < 0.003 || far < 0.6) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying float vAlpha;
      varying vec3 vLight;
      varying float vMist;
      varying vec2 vWisp;
      varying float vSnow;
      uniform float uRain;
      uniform float uWetness;
      uniform sampler2D uPuddleMap;
      void main() {
        float shape;
        if (vMist > 0.5) {
          // Torn threads: noise that is stretched along the veil, cut hard enough to leave gaps.
          float across = 1.0 - vCorner.x * vCorner.x;
          float along = 1.0 - vCorner.y * vCorner.y;
          float threads = texture2D(uPuddleMap, vec2(vCorner.x * 0.16, vCorner.y * 0.05) + vWisp).r * 0.6 + texture2D(uPuddleMap, vec2(vCorner.x * 0.6, vCorner.y * 0.3) - vWisp.yx).r * 0.4;
          float body = across * across * along;
          shape = body * 1.15 * smoothstep(0.3, 0.62, threads + 0.22 * body) * softness(0.35);
        } else {
          shape = (1.0 - vCorner.x * vCorner.x) * (1.0 - vCorner.y * vCorner.y) * softness(0.04);
        }
        gl_FragColor = vec4(vLight, clamp(shape * vAlpha * mix(uWetness * (0.6 + 0.4 * min(uRain, 1.6)), 1.0, vSnow), 0.0, 1.0));
      }
    `,
  });

  const ground: Ground = { snow: 0, water: 0, rubber: 0 };
  return (frame) => {
    const { feel } = frame.sim;
    geometry.instanceCount = boxes.count * perVehicle;
    uFeel.value = feel.speed;
    const under = (i: number, x: number, s: number) => {
      let water = 0;
      let loose = 0;
      for (let k = 0; k < 4; k++) {
        sample(s - k * 1.5, x, ground);
        water += ground.water / 4;
        loose += ground.snow / 4;
      }
      snow[i] = loose;
      // Ice has nothing to give; loose snow has its own clumps and plume in snowSpray.ts.
      wet[i] = Math.max(water, loose > 0.5 ? loose * 0.35 : 0);
    };
    boxes.states.forEach((car, i) => {
      if (car) under(i, car.x, car.s);
      else wet[i] = 0;
    });
  };
}
