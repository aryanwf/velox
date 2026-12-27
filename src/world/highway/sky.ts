import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector2, Vector3, type IUniform } from 'three';
import { LAYER } from '../../core/stages';
import type { GameContext } from '../../core/types';
import { NOISE } from './glsl';

/** The skyline of the city: direction on the map and half its width, radians. The start straight points a little to its left. */
const TOWN = { bearing: 0.1, width: 0.17 } as const;

export interface HighwaySky {
  readonly mesh: Mesh;
  readonly top: Color;
  readonly horizon: Color;
  readonly cloud: Color;
  /** 0 clear .. 1 overcast. */
  readonly cover: IUniform<number>;
  readonly stars: IUniform<number>;
  /** Towards the sun or the moon, on the map. */
  readonly sun: Vector3;
  readonly sunColor: Color;
  /** 0 night .. 1 day: snow on the far hills shows. */
  readonly daylight: IUniform<number>;
  /** Heading of the road at the player, radians: the sky stays where it is while the road turns. */
  turn(heading: number): void;
}

/** Winter sky: a gradient, drifting cloud in two layers, stars between them and the glow of towns under it. */
export function createSky(ctx: GameContext): HighwaySky {
  const top = new Color();
  const horizon = new Color();
  const cloud = new Color();
  const cover = { value: 0.5 };
  const stars = { value: 1 };
  const sun = new Vector3(0, 1, 0);
  const sunColor = new Color(0, 0, 0);
  const daylight = { value: 0 };
  const heading = new Vector2(0, 1);
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: top }, uHorizon: { value: horizon }, uCloud: { value: cloud },
      uCover: cover, uStars: stars, uHeading: { value: heading },
      uSun: { value: sun }, uSunColor: { value: sunColor }, uDaylight: daylight, uTime: ctx.uniforms.uTime,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uCloud;
      uniform float uCover;
      uniform float uStars;
      uniform vec2 uHeading;
      uniform vec3 uSun;
      uniform vec3 uSunColor;
      uniform float uDaylight;
      uniform float uTime;
      varying vec3 vDirection;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDirection);
        d.xz = vec2(d.x * uHeading.y - d.z * uHeading.x, d.x * uHeading.x + d.z * uHeading.y);
        float up = max(d.y, 0.0);
        vec3 color = mix(uHorizon, uTop, 1.0 - exp(-up * 4.5));
        float toSun = max(dot(d, uSun), 0.0);
        vec3 halo = uSunColor * (0.05 * pow(toSun, 6.0) + 0.1 * pow(toSun, 60.0));
        color += halo + uSunColor * 6.0 * smoothstep(0.99985, 0.99993, toSun);
        // Flat cloud layers seen from below: they crowd together towards the horizon.
        vec2 at = d.xz / (up + 0.09);
        float broad = hwFbm(at * 0.75 + vec2(uTime * 0.004, 3.0));
        float torn = hwFbm(at * vec2(2.3, 1.7) + broad * 1.6 - uTime * 0.007);
        float veil = smoothstep(1.02 - uCover, 1.32 - uCover * 0.8, broad * 0.72 + torn * 0.5 + 0.12);
        veil *= smoothstep(0.0, 0.07, up);
        vec3 cells = floor(d * 170.0);
        float roll = hwHash(cells.xy + cells.z * 17.0);
        vec3 within = fract(d * 170.0) - 0.5;
        float star = step(0.9965, roll) * smoothstep(0.32, 0.0, length(within)) * fract(roll * 7919.0);
        color += vec3(0.8, 0.9, 1.0) * star * uStars * smoothstep(0.05, 0.3, up) * 0.5;
        color = mix(color, uCloud * mix(0.55, 1.25, torn) + halo * 1.6, veil * 0.85);
        vec2 around = normalize(d.xz);
        float slope = d.y / max(length(d.xz), 0.001);
        float town = smoothstep(0.55, 0.85, hwNoise(around * 2.3 + 8.0));
        color += vec3(0.17, 0.105, 0.05) * town * exp(-max(slope, 0.0) * 13.0) * (1.0 - uDaylight);
        float bearing = atan(around.x, -around.y) - ${TOWN.bearing.toFixed(3)};
        float across = bearing / ${TOWN.width.toFixed(3)};
        if (abs(across) < 1.0) {
          float block = floor(bearing * 105.0);
          float tall = hwHash(vec2(block, 3.0));
          // A closed row of low houses, with a few taller buildings towards the middle.
          float roof = 0.03 + (1.0 - across * across) * (0.012 + 0.02 * hwHash(vec2(block, 5.0)) + 0.055 * tall * tall * tall);
          vec2 pane = vec2(fract(bearing * 105.0) * 7.0, slope * 420.0);
          float shown = step(slope, roof);
          float lit = step(0.62, hwHash(floor(pane) + block * 7.0)) * step(0.25, fract(pane.x)) * step(0.35, fract(pane.y)) * step(slope, roof - 0.003);
          // Walls catch the light of the streets: a little brighter than the sky behind them, most of all near the ground.
          float foot = 1.0 - clamp(slope / roof, 0.0, 1.0);
          vec3 wall = uHorizon * vec3(1.1, 0.98, 1.0) * mix(1.25, 1.75, foot) * (0.86 + 0.28 * hwHash(vec2(block, 9.0)));
          vec3 tone = mix(wall, uHorizon * 0.9, uDaylight) + vec3(1.0, 0.72, 0.42) * lit * 0.45 * (1.0 - uDaylight);
          color = mix(color, tone, shown);
        }
        for (int i = 0; i < 2; i++) {
          float far = float(1 - i);
          float ridge = mix(0.012, 0.03, far) + mix(0.035, 0.075, far) * hwFbm(around * mix(9.0, 5.0, far) + far * 31.0)
            + 0.008 * hwNoise(around * 90.0) * (1.0 - far);
          // The far hills open up where the town lies, so that it stands on the ground.
          ridge *= mix(1.0, mix(0.25, 1.0, smoothstep(0.85, 1.6, abs(across))), far);
          vec3 hill = mix(uHorizon * 0.5, uHorizon * 0.85, far);
          float white = smoothstep(0.3, 0.6, hwNoise(vec2(around.x * 40.0 + around.y * 31.0, slope * 60.0)) + slope * 4.0);
          hill = mix(hill, uHorizon * mix(0.75, 0.95, far), white * uDaylight * 0.8);
          color = mix(color, hill, smoothstep(0.0012, -0.0012, slope - ridge));
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const mesh = new Mesh(new SphereGeometry(1, 32, 24), material);
  mesh.name = 'highway-sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.layers.set(LAYER.SHARED);
  ctx.scene.add(mesh);
  return { mesh, top, horizon, cloud, cover, stars, sun, sunColor, daylight, turn: (h) => heading.set(Math.sin(h), Math.cos(h)) };
}
