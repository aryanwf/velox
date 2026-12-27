import { InstancedBufferAttribute, type IUniform } from 'three';
import type { FrameInfo, GameContext } from '../core/types';
import { quadGeometry, type Particles } from './particles';

/** Rain volume around the camera. The z size divides ORIGIN_STEP. */
const BOX = [30, 14, 64] as const;
/** uRain at which every drop in the buffer falls: a storm. */
export const FULL_RAIN = 1.6;

/**
 * Each streak is the path of a drop as the camera sees it while the shutter is open: straight down when standing,
 * towards the viewer at speed. So it fans out from the vanishing point by itself.
 */
export function createRain(ctx: GameContext, particles: Particles): (frame: FrameInfo) => void {
  const rng = ctx.rng.fork('rain');
  const count = Math.round(ctx.quality.rainDrops * FULL_RAIN);
  const drop = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    drop.set([rng.range(0, BOX[0]), rng.range(0, BOX[1]), rng.range(0, BOX[2]), rng.next()], i * 4);
  }
  const geometry = quadGeometry();
  geometry.setAttribute('drop', new InstancedBufferAttribute(drop, 4));
  geometry.instanceCount = count;
  const { uTime, uRain, uShelter } = ctx.uniforms;
  const uRush: IUniform<number> = { value: 0 };
  const uOpen: IUniform<number> = { value: 0.02 };
  particles.add('rain', 2, geometry, {
    uniforms: { uTime, uRain, uShelter, uRush, uOpen },
    vertexShader: /* glsl */ `
      attribute vec4 drop;
      uniform float uTime;
      uniform float uRain;
      uniform vec2 uShelter;
      uniform vec2 uResolution;
      /** m/s at which the drops come towards the camera. */
      uniform float uRush;
      uniform float uOpen;
      varying float vAlpha;
      varying vec2 vAcross;
      varying float vGlow;
      const vec3 BOX = vec3(${BOX.map((v) => v.toFixed(1)).join(', ')});
      void main() {
        float fall = 9.0 + 5.0 * fract(drop.w * 7.3);
        vec3 p = drop.xyz;
        // Whole falls per loop of the noise-free clock keep every drop continuous.
        p.y -= mod(uTime * fall, BOX.y);
        vec3 centre = cameraPosition + vec3(0.0, 1.0, -BOX.z * 0.42);
        p = mod(p - centre, BOX) - BOX * 0.5 + centre;
        vec3 path = vec3(0.5 + 0.6 * fract(drop.w * 3.7), -fall, uRush) * uOpen * (0.7 + 0.6 * fract(drop.w * 13.1));
        vec4 a = viewMatrix * vec4(p, 1.0);
        vec4 b = viewMatrix * vec4(p + path, 1.0);
        float near = -max(a.z, b.z);
        vec4 ca = projectionMatrix * a;
        vec4 cb = projectionMatrix * b;
        vec2 pa = ca.xy / ca.w * uResolution;
        vec2 pb = cb.xy / cb.w * uResolution;
        vec2 dir = normalize(pb - pa + vec2(0.0001, 0.0));
        vec4 clip = mix(ca, cb, position.y);
        // Never thinner than a pixel; thin drops get fainter instead, which does not flicker.
        float width = 0.005 * projectionMatrix[1][1] * uResolution.y / max(clip.w, 0.1);
        float shown = max(width, 1.7);
        clip.xy += vec2(-dir.y, dir.x) * position.x * shown / uResolution * clip.w;
        gl_Position = clip;
        vAcross = vec2(position.x, position.y);
        float far = distance(p, cameraPosition);
        vAlpha = min(width / shown, 1.0) * smoothstep(34.0, 12.0, far) * smoothstep(0.9, 2.2, near);
        vec3 look = normalize(p - cameraPosition);
        vGlow = pow(max(-look.z, 0.0), 10.0) * smoothstep(0.35, 0.0, abs(look.y - 0.03));
        // No rain under a roof.
        if (p.z > uShelter.x && p.z < uShelter.y) vAlpha = 0.0;
        if (near < 0.7 || drop.w * ${FULL_RAIN.toFixed(1)} > uRain) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec2 vAcross;
      varying float vGlow;
      void main() {
        float shape = (1.0 - vAcross.x * vAcross.x) * smoothstep(0.0, 0.25, vAcross.y) * smoothstep(1.0, 0.6, vAcross.y);
        // Drops in front of the bright end of the street catch its light.
        vec3 color = mix(vec3(0.34, 0.4, 0.47), vec3(1.05, 1.2, 1.38), vGlow);
        gl_FragColor = vec4(color, 0.6 * shape * vAlpha * softness(0.3));
      }
    `,
  });
  return ({ sim }) => {
    const { player, feel } = sim;
    // Less than the real speed: at 200 km/h every drop would be a line across the whole picture, and the road could not be read.
    uRush.value = player.speed * (0.26 + 0.3 * feel.speed);
    uOpen.value = 0.021 + 0.007 * feel.speed;
  };
}
