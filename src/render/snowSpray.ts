import { Color, DataTexture, DataUtils, HalfFloatType, InstancedBufferAttribute, Vector2, Vector3, type IUniform, type ShaderMaterial, type Texture } from 'three';
import type { MapEnvironment } from '../core/environment';
import type { GameContext, VehicleState, WheelState } from '../core/types';
import type { Ground, GroundSampler } from './ground';
import { SUNLIT_GLSL, type ShadowUniforms } from './mapShadows';
import { quadGeometry, type Particles } from './particles';
import type { StreetUniforms } from './surfaces';
import { MAX_VEHICLES, type VehicleBoxes } from './vehicleBoxes';

/** Per vehicle: handfuls of crumbs, then puffs of the plume. */
const COUNTS = { low: [24, 24], medium: [60, 50], high: [120, 96], ultra: [190, 140] } as const;

/** Crumbs in a handful. */
const CRUMBS = 9;

const HEAD = /* glsl */ `
attribute vec4 grain;
uniform float uTime;
uniform vec2 uResolution;
uniform vec4 uPlace[${MAX_VEHICLES}];
uniform vec4 uBox[${MAX_VEHICLES}];
uniform vec4 uWheels[${MAX_VEHICLES}];
uniform float uGroundY[${MAX_VEHICLES}];
/** 0..1.5 snow in the air behind the left and the right wheels. */
uniform vec2 uThrown[${MAX_VEHICLES}];
uniform vec3 uSunDirection;
uniform vec3 uSunColor;
/** Light from the sky and from the snow all around. */
uniform vec3 uAir;
/** Light that snow on the ground throws back in the shade. */
uniform vec3 uShade;
/** Seconds for which the shutter stays open, as in the motion blur. */
uniform float uShutter;
/** 0 day .. 1 night. */
uniform float uNight;
uniform samplerCube uStreetB;
varying vec2 vCorner;
varying vec3 vSky;
varying vec3 vSun;
varying float vAlpha;
varying vec4 vLook;
varying vec2 vAlong;
/** Its place, to look up the shade. */
varying vec3 vAt;

/** Light on snow in the shade. Like the snow on the ground it is bluer than the haze. */
vec3 shadeOf(vec3 seen) {
  vec3 air = max(uAir, seen);
  return mix(air, dot(air, vec3(0.3, 0.55, 0.15)) * vec3(0.78, 0.98, 1.4), 0.75);
}

vec3 turned(vec3 v, vec4 place) {
  return vec3(v.x * place.w + v.z * place.z, v.y, -v.x * place.z + v.z * place.w);
}
`;

/** Noise as fine as powder, 0..1. The shared puddle map is made for a street and has nothing this small. */
const POWDER = /* glsl */ `
float powderAt(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(12.99, 78.23)), dot(i + vec2(1.0, 0.0), vec2(12.99, 78.23)), dot(i + vec2(0.0, 1.0), vec2(12.99, 78.23)), dot(i + 1.0, vec2(12.99, 78.23)))) * 43758.55);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
float powder(vec2 p) {
  // Bent by itself, which curls it. Every layer is turned, or their square cells add up to a block with straight sides.
  p += 1.1 * vec2(powderAt(p * 0.9 + 5.2), powderAt(p.yx * 0.9 + 17.4)) - 0.55;
  return powderAt(mat2(0.80, 0.60, -0.60, 0.80) * p) * 0.42 + powderAt(mat2(0.92, -2.11, 2.11, 0.92) * p + 1.7) * 0.35 + powderAt(mat2(5.12, 1.37, -1.37, 5.12) * p + 9.1) * 0.23;
}
`;

/** In the fragment shader, like the shafts: read in the vertex shader, the shadow map cost the page its graphics context. */
const SHADE = /* glsl */ `
varying vec3 vAt;
#ifdef HAS_SUN
${SUNLIT_GLSL}
float sunlit() { return nsrSunlit(vAt); }
#else
float sunlit() { return 1.0; }
#endif
`;

/** What level ground receives from a picture of the sky, or false if the picture cannot be read. */
function lightFromAbove(sky: Texture | null, out: Color): boolean {
  if (!(sky instanceof DataTexture) || sky.type !== HalfFloatType) return false;
  const { data, width, height } = sky.image as { data: Uint16Array; width: number; height: number };
  const sum = [0, 0, 0];
  let total = 0;
  for (let y = height >> 1; y < height; y += 2) {
    const weight = Math.sin(((2 * y + 1) / height - 1) * Math.PI);
    for (let x = 0; x < width; x += 4) {
      total += weight;
      for (let c = 0; c < 3; c++) sum[c]! += weight * DataUtils.fromHalfFloat(data[(y * width + x) * 4 + c]!);
    }
  }
  out.setRGB(sum[0]! / total, sum[1]! / total, sum[2]! / total);
  return true;
}

/**
 * Snow off the wheels: handfuls of small crumbs that spread, fall back and bounce once, and a plume that glows against a low sun. As with
 * the spray, every piece is a function of time and the vehicle's place, so nothing is stored and a still is complete.
 */
export class SnowSpray {
  private readonly thrown = Array.from({ length: MAX_VEHICLES }, () => new Vector2());
  private readonly geometries;
  private readonly counts;
  private readonly materials: ShaderMaterial[];
  private readonly sunDirection: IUniform<Vector3> = { value: new Vector3(0, 1, 0) };
  private readonly sunColor: IUniform<Color> = { value: new Color(0) };
  private readonly air: IUniform<Color> = { value: new Color(0) };
  private readonly shade: IUniform<Color> = { value: new Color(0) };
  private readonly fromSky = new Color();
  private sky: Texture | null = null;
  private readonly shutter: IUniform<number> = { value: 0 };
  private readonly night: IUniform<number> = { value: 0 };
  private readonly ground: Ground = { snow: 0, water: 0, rubber: 0 };

  constructor(ctx: GameContext, particles: Particles, private readonly boxes: VehicleBoxes, street: StreetUniforms, private readonly sample: GroundSampler) {
    const rng = ctx.rng.fork('snow-spray');
    this.counts = COUNTS[ctx.quality.name];
    this.geometries = this.counts.map((each) => {
      const count = each * MAX_VEHICLES;
      const grain = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) grain.set([Math.floor(i / each), rng.next(), rng.next(), rng.next()], i * 4);
      const geometry = quadGeometry();
      geometry.setAttribute('grain', new InstancedBufferAttribute(grain, 4));
      geometry.instanceCount = 0;
      return geometry;
    });
    const { uTime } = ctx.uniforms;
    const uniforms = {
      uTime, uStreetB: street.uStreetB, uPlace: { value: boxes.place }, uBox: { value: boxes.size }, uWheels: { value: boxes.wheels },
      uGroundY: { value: boxes.groundY }, uThrown: { value: this.thrown }, uSunDirection: this.sunDirection, uSunColor: this.sunColor, uAir: this.air, uShade: this.shade, uShutter: this.shutter, uNight: this.night,
    };
    const clumps = particles.add('snow-clumps', 1, this.geometries[0]!, {
      uniforms,
      vertexShader: /* glsl */ `${HEAD}
        void main() {
          int id = int(grain.x + 0.5);
          vec4 place = uPlace[id];
          vec4 wheels = uWheels[id];
          float speed = max(uBox[id].w, 0.0);
          float side = fract(grain.w * 31.0) < 0.5 ? -1.0 : 1.0;
          float strength = side < 0.0 ? uThrown[id].x : uThrown[id].y;
          float life = 0.75 + 0.35 * grain.z;
          float clock = uTime / life + grain.y;
          float t = fract(clock) * life;
          float seed = fract(grain.w * 7.0 + floor(clock) * 0.618);
          float third = fract(seed * 43.77);
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vCorner = vec2(position.x, position.y * 2.0 - 1.0);
          vSky = vSun = vec3(0.0);
          vAlpha = 0.0;
          vAt = vec3(0.0);
          vLook = vec4(0.0);
          vAlong = vec2(1.0, 0.0);
          if (fract(grain.w * 57.0) * 0.98 + 0.01 > strength) return;
          float force = 0.55 + 0.45 * min(strength, 1.3);
          float pace = 0.35 + 0.65 * clamp(speed / 30.0, 0.0, 1.3);
          float up = (1.0 + 3.0 * seed) * pace * force;
          float from = 0.08 + 0.22 * third;
          float lands = (up + sqrt(up * up + 19.62 * from)) / 9.81;
          // The tyre throws it forwards as well, so in the air it stays near the car; on the ground it falls behind.
          vec3 flight = vec3(
            side * (0.15 + 1.9 * fract(seed * 9.7) * fract(seed * 9.7)) * pace * force,
            up - 9.81 * t,
            1.5 + speed * (0.05 + 0.13 * third)
          );
          vec3 way = vec3(flight.x * min(t, lands + 0.1), from + up * t - 4.905 * t * t, flight.z * min(t, lands));
          if (t > lands) {
            float after = t - lands;
            float hop = 0.3 * (9.81 * lands - up);
            way.y = max(hop * after - 4.905 * after * after, 0.0) + 0.01;
            way.z += speed * 0.8 * after;
            flight = vec3(0.0, way.y > 0.011 ? hop - 9.81 * after : 0.0, speed * 0.8);
          }
          float axle = grain.z < 0.7 ? wheels.z + 0.3 : wheels.y + 0.3;
          vec3 local = vec3(side * wheels.x + (third - 0.5) * 0.28 + way.x, way.y, axle + way.z);
          vec3 p = vec3(place.x, uGroundY[id], place.y) + turned(local, place);
          vec4 view = viewMatrix * vec4(p, 1.0);
          float far = -view.z;
          if (far < 1.2 || far > 70.0) return;
          // The way it covers on the picture while the shutter is open, in metres at its distance.
          vec4 next = viewMatrix * vec4(p + turned(flight, place) * uShutter, 1.0);
          vec2 streak = next.xy * (far / max(-next.z, 0.3)) - view.xy;
          float smear = min(length(streak), 0.6);
          vec2 along = smear > 0.0005 ? normalize(streak) : vec2(1.0, 0.0);
          float spread = 0.03 + (0.07 + 0.16 * seed) * sqrt(t);
          vec2 half_ = vec2(spread + 0.5 * smear, spread) * 1.12;
          vec2 at = vCorner * half_;
          view.xy += along * at.x + vec2(-along.y, along.x) * at.y;
          gl_Position = projectionMatrix * view;
          vAlpha = smoothstep(0.0, 0.03, t) * smoothstep(life, life * 0.7, t) * smoothstep(1.4, 3.0, far) * smoothstep(70.0, 40.0, far);
          // By night the ones that fly high pass in front of the car and show as dark specks on its paint: only the low ones stay.
          vAlpha *= 1.0 - uNight * smoothstep(0.15, 0.45, way.y);
          vSky = uShade;
          vAt = p;
          vSun = uSunColor;
          vCorner = at;
          vLook = vec4(seed * 91.0 + 3.0, spread, 0.5 * smear, far / (projectionMatrix[1][1] * uResolution.y * 0.5));
          vAlong = along;
        }
      `,
      fragmentShader: /* glsl */ `${SHADE}${POWDER}
        uniform vec3 uSunDirection;
        /** 0 day .. 1 night. */
        uniform float uNight;
        /** Metres from the middle of the handful: along its flight, and across. */
        varying vec2 vCorner;
        varying vec3 vSky;
        varying vec3 vSun;
        varying float vAlpha;
        /** Seed, reach of the handful, half the smear, size of a pixel. */
        varying vec4 vLook;
        varying vec2 vAlong;
        float roll(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          vec2 across = vec2(-vAlong.y, vAlong.x);
          vec3 sun = normalize(mat3(viewMatrix) * uSunDirection);
          vec3 above = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0);
          // A breath of powder holds the crumbs together.
          vec2 reach = vCorner / vec2(vLook.y + vLook.z, vLook.y);
          float rim = max(1.0 - dot(reach, reach), 0.0);
          float cover = 0.42 * rim * rim * smoothstep(0.36, 0.72, powder(vCorner * 13.0 + vLook.x));
          // Share of the light of the sky, and of the sun.
          vec2 tone = vec2(1.0, 0.7);
          for (int i = 0; i < ${CRUMBS}; i++) {
            float n = vLook.x + float(i) * 7.31;
            float a = roll(n) * 6.28318;
            vec2 centre = vec2(cos(a), sin(a)) * sqrt(roll(n + 1.7)) * vLook.y * 0.9;
            // Most are 1 to 3 cm across. One in ten handfuls has a bigger one.
            float size = 0.005 + 0.011 * roll(n + 2.9);
            if (i == 0 && roll(n + 4.1) > 0.9) size = 0.022;
            float seen = max(size, 0.75 * vLook.w);
            vec2 d = vCorner - centre;
            // Each flies a little its own way and at its own pace, or their streaks would lie side by side like combed hair.
            float smear = vLook.z * (0.25 + 0.75 * roll(n + 6.1));
            float bend = 0.9 * (roll(n + 7.7) - 0.5);
            d = vec2(d.x + d.y * bend, d.y - d.x * bend);
            // It comes and goes while the shutter is open, so a streak has no hard ends.
            float ends = max(1.0 - abs(d.x) / (smear + 1.6 * seen), 0.0);
            d.x = sign(d.x) * max(abs(d.x) - smear, 0.0);
            d /= seen;
            if (dot(d, d) > 2.6) continue;
            // Broken, not round: two slow waves push the outline in and out, differently for every crumb.
            float shape = length(d * vec2(1.0, 1.0 + 0.5 * roll(n + 5.3))) + 0.3 * sin(d.x * 1.9 + n) * sin(d.y * 2.3 + n * 1.7);
            float solid = smoothstep(1.1, 0.35, shape) * min(1.0, (size * size) / (seen * seen));
            // Smeared over a longer way it covers each point for a shorter time.
            solid *= min(1.0, 1.8 * seen / (seen + smear)) * mix(1.0, smoothstep(0.0, 0.8, ends), smear / (smear + seen));
            vec2 q = clamp(d, -1.0, 1.0) * 0.8;
            vec3 normal = normalize(vec3(vAlong * q.x + across * q.y, sqrt(max(1.0 - dot(q, q), 0.05))));
            float lit = max(0.25 + 0.75 * dot(normal, sun), 0.0) + 0.3 * pow(max(-sun.z, 0.0), 2.0);
            float now = 1.0 - (1.0 - cover) * (1.0 - solid);
            tone = mix(tone, vec2(1.15 + 0.15 * dot(normal, above), 1.15 * lit + 0.45 * uNight), solid / max(now, 0.001));
            cover = now;
          }
          if (cover < 0.01) discard;
          vec3 color = 0.9 * (vSky * tone.x + vSun * sunlit() * tone.y * 0.32);
          gl_FragColor = vec4(color, cover * vAlpha * softness(0.04));
        }
      `,
    });
    const plume = particles.add('snow-plume', 1, this.geometries[1]!, {
      uniforms,
      vertexShader: /* glsl */ `${HEAD}
        void main() {
          int id = int(grain.x + 0.5);
          vec4 place = uPlace[id];
          vec4 wheels = uWheels[id];
          float speed = max(uBox[id].w, 0.0);
          float side = fract(grain.w * 31.0) < 0.5 ? -1.0 : 1.0;
          float strength = side < 0.0 ? uThrown[id].x : uThrown[id].y;
          float life = 0.8 + 0.6 * grain.z;
          float clock = uTime / life + grain.y;
          float age = fract(clock);
          float t = age * life;
          float seed = fract(grain.w * 7.0 + floor(clock) * 0.618);
          float other = fract(seed * 17.31);
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vCorner = vec2(position.x, position.y * 2.0 - 1.0);
          vSky = vSun = vec3(0.0);
          vAlpha = 0.0;
          vAt = vec3(0.0);
          vLook = vec4(0.0);
          vAlong = vec2(1.0, 0.0);
          if (strength < 0.03) return;
          float pace = clamp(speed / 28.0, 0.0, 1.4);
          // Air stops powder at once: it hangs where it was thrown and the car leaves it behind.
          float slow = 1.0 - exp(-3.5 * t);
          vec3 local = vec3(
            side * (wheels.x + (0.25 + 1.1 * seed) * slow * (0.4 + 0.6 * strength)),
            0.12 + (0.35 + 1.0 * other) * slow * (0.35 + 0.75 * strength) * (0.4 + 0.6 * pace) - 0.12 * t * t,
            (other < 0.8 ? wheels.z : wheels.y) + 0.3 + speed * (0.1 * t + 0.4 * t * t)
          );
          vec3 p = vec3(place.x, uGroundY[id], place.y) + turned(local, place);
          float radius = (0.1 + (0.26 + 0.42 * seed) * sqrt(age)) * (0.7 + 0.4 * strength);
          vec4 view = viewMatrix * vec4(p, 1.0);
          float far = -view.z;
          if (far < 0.8 || far > 130.0) return;
          view.xy += vCorner * radius * vec2(1.1, 0.95);
          gl_Position = projectionMatrix * view;
          vAlpha = min(strength, 1.2) * (0.25 + 0.75 * min(pace, 1.0)) * smoothstep(0.0, 0.08, age) * pow(1.0 - age, 1.4) * smoothstep(1.8, 5.5, far) * smoothstep(130.0, 70.0, far);
          vSky = shadeOf(0.5 * (textureLod(uStreetB, vec3(0.0, 1.0, -0.2), 6.0).rgb + textureLod(uStreetB, vec3(side, 0.35, 0.2), 6.0).rgb));
          vec3 sight = normalize(p - cameraPosition);
          // Fine snow scatters mostly forwards, so it lights up in front of the sun.
          float forward = pow(max(dot(sight, normalize(uSunDirection)), 0.0), 5.0);
          vAt = p;
          vSun = uSunColor * (0.14 + 0.36 * forward);
          vLook = vec4(seed * 7.0, other * 5.0 - age * 0.1, 0.0, 0.0);
        }
      `,
      fragmentShader: /* glsl */ `${SHADE}${POWDER}
        uniform vec3 uSunDirection;
        varying vec2 vCorner;
        varying vec3 vSky;
        varying vec3 vSun;
        varying float vAlpha;
        varying vec4 vLook;
        void main() {
          float rim = max(1.0 - dot(vCorner, vCorner), 0.0);
          // Every puff has its own turn, so that the noise shows no common direction.
          float turn = vLook.x * 5.0;
          float wisp = powder(mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * vCorner * 2.6 + vLook.xy * 9.0);
          // Torn from the rim inwards, so that no two puffs have the same outline.
          float shape = smoothstep(0.0, 1.0, rim) * smoothstep(0.45, 1.1, wisp + 0.5 * rim);
          // Billows are bright on the side of the sun and dim behind.
          vec2 toSun = (mat3(viewMatrix) * uSunDirection).xy;
          float side = clamp(0.75 + 0.45 * dot(vCorner, toSun) + 1.1 * (wisp - 0.5), 0.3, 1.4);
          // The thin edge of a cloud passes more light than its middle.
          gl_FragColor = vec4(0.9 * (vSky * 1.1 + vSun * sunlit() * side * (1.25 - 0.5 * rim)), 0.7 * (1.0 - exp(-1.9 * shape * vAlpha)) * softness(0.4));
        }
      `,
    });
    this.materials = [clumps, plume];
  }

  /** Lets shade fall on the snow in the air. Call before the first frame. */
  useSun(shadows: ShadowUniforms): void {
    for (const material of this.materials) {
      Object.assign(material.uniforms, shadows);
      material.defines['HAS_SUN'] = 1;
      material.needsUpdate = true;
    }
  }

  update(environment: MapEnvironment | null, shutter: number): void {
    this.shutter.value = shutter;
    const { boxes, thrown } = this;
    let any = false;
    boxes.states.forEach((state, i) => {
      const at = thrown[i]!;
      at.x = at.y = 0;
      if (!state) return;
      const wheels = 'wheels' in state ? (state as VehicleState & { wheels: readonly WheelState[] }).wheels : null;
      const half = boxes.wheels[i]!.x;
      for (const side of [-1, 1] as const) {
        const { snow } = this.sample(state.s, state.x + side * half, this.ground);
        // Ice has none to give.
        const loose = Math.min(1, Math.max(0, (snow - 0.35) / 0.4)) * (0.6 + 0.4 * snow);
        if (loose <= 0) continue;
        let slip = 0;
        let load = 1;
        if (wheels) {
          const [front, rear] = side < 0 ? [wheels[0], wheels[2]] : [wheels[1], wheels[3]];
          if (front && rear) {
            slip = Math.max(front.slip * 0.8, rear.slip);
            load = Math.min(1, Math.max(front.load, rear.load));
          }
        }
        const amount = loose * load * (0.95 * Math.min(1, Math.abs(state.speed) / 24) + 0.85 * slip);
        if (side < 0) at.x = amount;
        else at.y = amount;
        any ||= amount > 0.02;
      }
    });
    this.geometries.forEach((geometry, i) => (geometry.instanceCount = any ? boxes.count * this.counts[i]! : 0));
    if (!any) return;
    if (environment) {
      this.sunDirection.value.copy(environment.sun.direction);
      this.sunColor.value.copy(environment.sun.color).multiplyScalar(environment.sun.intensity);
      this.air.value.copy(environment.fog.color);
      // By night the moon is most of the light on snow, and a crumb turned away from it showed as a black speck.
      this.night.value = environment.night;
      if (environment.light !== this.sky) {
        this.sky = environment.light;
        if (!lightFromAbove(this.sky, this.fromSky)) this.fromSky.copy(environment.fog.color);
      }
      this.shade.value.copy(this.fromSky).multiplyScalar(environment.lightIntensity);
    } else this.sunColor.value.setRGB(0, 0, 0);
  }
}
