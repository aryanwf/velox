import { InstancedBufferAttribute, type IUniform } from 'three';
import type { FrameInfo, GameContext } from '../core/types';
import { quadGeometry, type Particles } from './particles';
import type { StreetUniforms } from './surfaces';

/** Snow around the camera. The z size divides ORIGIN_STEP. */
const BOX = [28, 13, 64] as const;
/** Amount at which every flake in the buffer falls. */
const FULL = 1.6;

/** Falling snow. Flakes drift when the car stands and rush past as short streaks at speed. */
export function createSnowfall(ctx: GameContext, particles: Particles, street: StreetUniforms): (frame: FrameInfo, amount: number) => void {
  const rng = ctx.rng.fork('snowfall');
  const count = Math.round(ctx.quality.rainDrops * FULL);
  const flake = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) flake.set([rng.range(0, BOX[0]), rng.range(0, BOX[1]), rng.range(0, BOX[2]), rng.next()], i * 4);
  const geometry = quadGeometry();
  geometry.setAttribute('flake', new InstancedBufferAttribute(flake, 4));
  geometry.instanceCount = 0;
  const uRush: IUniform<number> = { value: 0 };
  const { uTime, uShelter } = ctx.uniforms;
  particles.add('snowfall', 2, geometry, {
    uniforms: { uTime, uShelter, uRush, uStreetB: street.uStreetB },
    vertexShader: /* glsl */ `
      attribute vec4 flake;
      uniform float uTime;
      uniform vec2 uShelter;
      uniform vec2 uResolution;
      uniform float uRush;
      uniform samplerCube uStreetB;
      varying vec2 vCorner;
      varying float vStretch;
      varying float vAlpha;
      varying vec3 vLight;
      const vec3 BOX = vec3(${BOX.map((v) => v.toFixed(1)).join(', ')});
      void main() {
        float kind = fract(flake.w * 7.3);
        float fall = 0.9 + 0.9 * kind;
        vec3 p = flake.xyz;
        p.y -= mod(uTime * fall, BOX.y);
        // Every flake swings on its own.
        p.x += 0.35 * sin(uTime * (0.8 + kind) + flake.w * 40.0) + mod(uTime * 0.6, BOX.x);
        vec3 centre = cameraPosition + vec3(0.0, 1.0, -BOX.z * 0.42);
        p = mod(p - centre, BOX) - BOX * 0.5 + centre;
        vec4 a = viewMatrix * vec4(p, 1.0);
        vec4 b = viewMatrix * vec4(p + vec3(0.6, -fall, uRush) * 0.014, 1.0);
        float near = -max(a.z, b.z);
        vec4 ca = projectionMatrix * a;
        vec4 cb = projectionMatrix * b;
        vec2 path = (cb.xy / cb.w - ca.xy / ca.w) * uResolution * 0.5;
        float streak = length(path);
        vec2 dir = streak > 0.01 ? path / streak : vec2(0.0, 1.0);
        vec4 clip = mix(ca, cb, position.y);
        float size = (0.009 + 0.012 * fract(flake.w * 31.7)) * projectionMatrix[1][1] * uResolution.y * 0.5 / max(clip.w, 0.1);
        float shown = max(size, 0.9);
        // Rounded at both ends, so a flake that stands still is a disc.
        vec2 off = vec2(-dir.y, dir.x) * position.x * shown + dir * (position.y * 2.0 - 1.0) * shown;
        clip.xy += off / (uResolution * 0.5) * clip.w;
        gl_Position = clip;
        vCorner = vec2(position.x, position.y * 2.0 - 1.0);
        vStretch = 1.0 + streak / (2.0 * shown);
        float thin = size / shown;
        vAlpha = thin * thin * smoothstep(34.0, 14.0, distance(p, cameraPosition)) * smoothstep(0.7, 1.8, near) / sqrt(vStretch);
        vec3 toEye = normalize(cameraPosition - p);
        vec3 around = textureLod(uStreetB, vec3(0.0, 1.0, 0.0), 6.0).rgb + textureLod(uStreetB, -toEye + vec3(0.0, 0.3, 0.0), 4.0).rgb;
        vLight = min(around, vec3(4.0)) * 0.6 + vec3(0.05, 0.055, 0.065);
        if (near < 0.6 || (p.z > uShelter.x && p.z < uShelter.y)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying float vStretch;
      varying float vAlpha;
      varying vec3 vLight;
      void main() {
        vec2 q = vec2(vCorner.x, max(abs(vCorner.y) * vStretch - (vStretch - 1.0), 0.0));
        float shape = smoothstep(1.0, 0.25, length(q));
        gl_FragColor = vec4(vLight, 0.85 * shape * vAlpha * softness(0.1));
      }
    `,
  });
  return ({ sim }, amount) => {
    geometry.instanceCount = Math.round(count * Math.min(1, amount / FULL));
    uRush.value = sim.player.speed * (0.3 + 0.4 * sim.feel.speed);
  };
}
