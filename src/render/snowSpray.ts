import { Color, InstancedBufferAttribute, Vector2, Vector3, type IUniform, type ShaderMaterial } from 'three';
import type { MapEnvironment } from '../core/environment';
import type { GameContext, VehicleState, WheelState } from '../core/types';
import type { Ground, GroundSampler } from './ground';
import { SUNLIT_GLSL, type ShadowUniforms } from './mapShadows';
import { quadGeometry, type Particles } from './particles';
import type { StreetUniforms } from './surfaces';
import { MAX_VEHICLES, type VehicleBoxes } from './vehicleBoxes';

/** Per vehicle: clumps, then puffs of the plume. */
const COUNTS = { low: [18, 10], medium: [40, 20], high: [84, 36], ultra: [130, 56] } as const;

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
uniform samplerCube uStreetB;
varying vec2 vCorner;
varying vec3 vSky;
varying vec3 vSun;
varying float vAlpha;
varying vec4 vLook;
/** Its place, to look up the shade. */
varying vec3 vAt;

vec3 turned(vec3 v, vec4 place) {
  return vec3(v.x * place.w + v.z * place.z, v.y, -v.x * place.z + v.z * place.w);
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

/**
 * Snow off the wheels: clumps that tumble, fall back and bounce once, and a plume that glows against a low sun. As with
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
    const { uTime, uPuddleMap } = ctx.uniforms;
    const uniforms = {
      uTime, uPuddleMap, uStreetB: street.uStreetB, uPlace: { value: boxes.place }, uBox: { value: boxes.size }, uWheels: { value: boxes.wheels },
      uGroundY: { value: boxes.groundY }, uThrown: { value: this.thrown }, uSunDirection: this.sunDirection, uSunColor: this.sunColor, uAir: this.air,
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
          float other = fract(seed * 17.31);
          float third = fract(seed * 43.77);
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vCorner = vec2(position.x, position.y * 2.0 - 1.0);
          vSky = vSun = vec3(0.0);
          vAlpha = 0.0;
          vAt = vec3(0.0);
          vLook = vec4(0.0);
          if (fract(grain.w * 57.0) * 0.98 + 0.01 > strength) return;
          float force = 0.55 + 0.45 * min(strength, 1.3);
          float pace = 0.35 + 0.65 * clamp(speed / 30.0, 0.0, 1.3);
          // Few are big. The big ones fly lower.
          float size = 0.014 + 0.1 * other * other * other;
          float up = (1.0 + 3.0 * seed) * pace * force * (1.0 - 3.5 * size);
          float from = 0.08 + 0.22 * third;
          float lands = (up + sqrt(up * up + 19.62 * from)) / 9.81;
          float y = from + up * t - 4.905 * t * t;
          // The tyre throws it forwards as well, so in the air it stays near the car; on the ground it falls behind.
          float back = (1.5 + speed * (0.05 + 0.13 * third)) * min(t, lands);
          float across = side * (0.15 + 1.9 * fract(seed * 9.7) * fract(seed * 9.7)) * pace * force * min(t, lands + 0.1);
          if (t > lands) {
            float after = t - lands;
            float hop = 0.32 * (up - 9.81 * lands) * -1.0;
            y = max(hop * after - 4.905 * after * after, 0.0) + size * 0.5;
            back += speed * 0.8 * after;
          }
          float axle = grain.z < 0.7 ? wheels.z + 0.3 : wheels.y + 0.3;
          vec3 local = vec3(side * wheels.x + (third - 0.5) * 0.28 + across, y, axle + back);
          vec3 p = vec3(place.x, uGroundY[id], place.y) + turned(local, place);
          vec4 view = viewMatrix * vec4(p, 1.0);
          if (-view.z < 0.7 || -view.z > 90.0) return;
          // At least a pixel, and fainter instead of smaller.
          float pixel = -view.z / (projectionMatrix[1][1] * uResolution.y * 0.5);
          float shown = max(size, 0.8 * pixel);
          view.xy += vCorner * shown;
          gl_Position = projectionMatrix * view;
          vAlpha = min(1.0, size * size / (shown * shown) * 1.6) * smoothstep(0.0, 0.03, t) * smoothstep(life, life * 0.85, t) * smoothstep(0.7, 1.6, -view.z);
          vSky = max(uAir, 0.5 * (textureLod(uStreetB, vec3(0.0, 1.0, -0.2), 6.0).rgb + textureLod(uStreetB, vec3(side, 0.35, 0.2), 6.0).rgb));
          vAt = p;
          vSun = uSunColor;
          // Tumbling: the outline and the light on it turn together.
          vLook = vec4(seed * 40.0, (seed - 0.5) * 22.0 * t + seed * 6.28, other, 0.0);
        }
      `,
      fragmentShader: /* glsl */ `${SHADE}
        uniform vec3 uSunDirection;
        varying vec2 vCorner;
        varying vec3 vSky;
        varying vec3 vSun;
        varying float vAlpha;
        varying vec4 vLook;
        void main() {
          float c = cos(vLook.y), s = sin(vLook.y);
          vec2 q = mat2(c, -s, s, c) * vCorner;
          float a = atan(q.y, q.x);
          float edge = 0.78 + 0.13 * sin(a * 3.0 + vLook.x) + 0.08 * sin(a * 5.0 - vLook.x * 1.7) + 0.05 * sin(a * 11.0 + vLook.x);
          float r = length(vCorner) / edge;
          if (r > 1.0) discard;
          // A lumpy ball: facets from two waves over its surface.
          vec3 n = vec3(vCorner / edge, sqrt(max(1.0 - r * r, 0.0)));
          vec2 lump = vec2(sin(q.x * 7.0 + vLook.x), cos(q.y * 6.0 - vLook.x)) * 0.35;
          lump = mat2(c, s, -s, c) * lump;
          n = normalize(n + vec3(lump, 0.0));
          vec3 sun = normalize(mat3(viewMatrix) * uSunDirection);
          float lit = max(dot(n, sun) * 0.75 + 0.25, 0.0);
          // Light comes through the thin rim when the sun stands behind it.
          float through = pow(max(-sun.z, 0.0), 2.0) * smoothstep(0.35, 1.0, r) * 0.9;
          float up = 0.88 + 0.22 * dot(n, mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
          vec3 color = 0.9 * (vSky * up + vSun * sunlit() * (lit * 0.318 + through * 0.3 + 0.06));
          gl_FragColor = vec4(color, vAlpha * smoothstep(1.0, 0.85, r) * softness(0.03));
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
          float radius = (0.14 + (0.4 + 0.55 * seed) * sqrt(age)) * (0.7 + 0.4 * strength);
          vec4 view = viewMatrix * vec4(p, 1.0);
          float far = -view.z;
          if (far < 0.8 || far > 130.0) return;
          // Drawn out along the way the car went.
          vec3 trail = mat3(viewMatrix) * turned(vec3(0.0, 0.0, 1.0), place);
          view.xy += vCorner * radius * vec2(1.15, 0.85);
          view.xyz += trail * vCorner.y * radius * (0.4 + pace);
          if (view.z > -0.5) return;
          gl_Position = projectionMatrix * view;
          vAlpha = min(strength, 1.2) * (0.25 + 0.75 * min(pace, 1.0)) * smoothstep(0.0, 0.08, age) * pow(1.0 - age, 1.4) * smoothstep(1.5, 4.5, far) * smoothstep(130.0, 70.0, far);
          vSky = max(uAir, 0.5 * (textureLod(uStreetB, vec3(0.0, 1.0, -0.2), 6.0).rgb + textureLod(uStreetB, vec3(side, 0.35, 0.2), 6.0).rgb));
          vec3 sight = normalize(p - cameraPosition);
          // Fine snow scatters mostly forwards, so it lights up in front of the sun.
          float forward = pow(max(dot(sight, normalize(uSunDirection)), 0.0), 5.0);
          vAt = p;
          vSun = uSunColor * (0.2 + 0.9 * forward);
          vLook = vec4(seed * 7.0, other * 5.0 - age * 0.1, 0.0, 0.0);
        }
      `,
      fragmentShader: /* glsl */ `${SHADE}
        uniform sampler2D uPuddleMap;
        varying vec2 vCorner;
        varying vec3 vSky;
        varying vec3 vSun;
        varying float vAlpha;
        varying vec4 vLook;
        void main() {
          float rim = max(1.0 - dot(vCorner, vCorner), 0.0);
          float wisp = texture2D(uPuddleMap, vCorner * 0.13 + vLook.xy).r * 0.6 + texture2D(uPuddleMap, vCorner * 0.37 - vLook.yx).r * 0.4;
          float shape = rim * rim * smoothstep(0.18, 0.7, wisp + 0.35 * rim);
          // The thin edge of a cloud passes more light than its middle.
          gl_FragColor = vec4(0.9 * (vSky * 0.9 + vSun * sunlit() * (1.25 - 0.5 * rim)), min(1.5 * shape * vAlpha, 0.85) * softness(0.4));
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

  update(environment: MapEnvironment | null): void {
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
        const amount = loose * load * (0.75 * Math.min(1, Math.abs(state.speed) / 24) + 0.85 * slip);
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
    } else this.sunColor.value.setRGB(0, 0, 0);
  }
}
