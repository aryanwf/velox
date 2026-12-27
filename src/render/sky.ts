import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector2, Vector3, type IUniform } from 'three';
import { LAYER } from '../core/stages';
import type { GameContext } from '../core/types';
import type { StageLook } from './looks';

export interface CitySky {
  set(look: StageLook): void;
  /** Turns the sky with the road, and puts the sun in it. No sun: null. */
  aim(heading: number, sun: { readonly direction: Vector3; readonly color: Color; readonly intensity: number } | null): void;
}

/** Dome centred on whichever camera is drawing it: a gradient, clouds in front of stars, and the sun. */
export function createSky(ctx: GameContext): CitySky {
  const top = new Color();
  const horizon = new Color();
  const cover: IUniform<number> = { value: 0 };
  const stars: IUniform<number> = { value: 0 };
  const heading = new Vector2(0, 1);
  const sunAt = new Vector3(0, 1, 0);
  const sunColor = new Color(0, 0, 0);
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: top }, uHorizon: { value: horizon }, uCover: cover, uStars: stars, uHeading: { value: heading },
      uSun: { value: sunAt }, uSunColor: { value: sunColor }, uTime: ctx.uniforms.uTime, uNoise: ctx.uniforms.uPuddleMap,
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
      uniform float uCover;
      uniform float uStars;
      uniform vec2 uHeading;
      uniform vec3 uSun;
      uniform vec3 uSunColor;
      uniform float uTime;
      uniform sampler2D uNoise;
      varying vec3 vDirection;
      float noise(vec2 p) { return textureLod(uNoise, p, 1.0).r; }
      void main() {
        vec3 color = mix(uHorizon, uTop, smoothstep(0.0, 0.55, vDirection.y));
        vec3 d = normalize(vDirection);
        float toSun = max(dot(d, uSun), 0.0);
        vec3 halo = uSunColor * (0.05 * pow(toSun, 8.0) + 0.12 * pow(toSun, 70.0));
        color += halo + uSunColor * 5.0 * smoothstep(0.99985, 0.99994, toSun);
        if (uCover > 0.0 && d.y > 0.0) {
          vec3 m = vec3(d.x * uHeading.y - d.z * uHeading.x, d.y, d.x * uHeading.x + d.z * uHeading.y);
          vec3 cells = floor(m * 150.0);
          float roll = fract(sin(dot(cells, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float star = step(0.997, roll) * smoothstep(0.35, 0.0, length(fract(m * 150.0) - 0.5));
          color += vec3(0.75, 0.85, 1.0) * star * uStars * smoothstep(0.06, 0.4, d.y) * 0.35 * fract(roll * 7919.0);
          // Flat layers seen from below: they crowd together towards the horizon.
          vec2 at = m.xz / (d.y + 0.12);
          float broad = noise(at * 0.031 + uTime * 0.0002) * 0.6 + noise(at * 0.083 + 0.4) * 0.4;
          float torn = noise(at * 0.19 - uTime * 0.0005) * 0.6 + noise(at * 0.47 + broad * 0.05) * 0.4;
          float veil = smoothstep(1.0 - uCover, 1.45 - uCover, broad * 0.68 + torn * 0.32 + 0.1);
          vec3 cloud = mix(uTop, uHorizon, 0.62) * mix(0.75, 1.3, torn) + halo * 1.4 + uSunColor * 0.045;
          color = mix(color, cloud, veil * 0.85 * smoothstep(0.0, 0.12, d.y));
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const sky = new Mesh(new SphereGeometry(1, 32, 24), material);
  sky.name = 'sky';
  sky.frustumCulled = false;
  sky.renderOrder = 1000;
  sky.layers.set(LAYER.SHARED);
  ctx.scene.add(sky);
  return {
    set(look) {
      top.set(look.skyTop);
      horizon.set(look.skyHorizon);
      cover.value = look.cover;
      stars.value = look.stars;
    },
    aim(turn, sun) {
      heading.set(Math.sin(turn), Math.cos(turn));
      if (sun) {
        sunAt.copy(sun.direction).normalize();
        sunColor.copy(sun.color).multiplyScalar(sun.intensity * 0.5);
      } else sunColor.setRGB(0, 0, 0);
    },
  };
}
