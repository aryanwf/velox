import { InstancedBufferAttribute, type IUniform } from 'three';
import { ROAD } from '../core/config';
import type { FrameInfo, GameContext } from '../core/types';
import { quadGeometry, type Particles } from './particles';
import { FULL_RAIN } from './rain';

const COUNTS = { low: 0, medium: 350, high: 800, ultra: 1400 } as const;
/** Metres of road ahead of the camera that show splashes; divides ORIGIN_STEP. */
const REACH = 32;

/** Small crowns where drops hit the road. Each spot is reused somewhere else as soon as its splash is over. */
export function createSplashes(ctx: GameContext, particles: Particles): (frame: FrameInfo) => void {
  const count = COUNTS[ctx.quality.name];
  if (count === 0) return () => {};
  const rng = ctx.rng.fork('splashes');
  const spot = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) spot.set([rng.next(), rng.next(), rng.next(), rng.next()], i * 4);
  const geometry = quadGeometry();
  geometry.setAttribute('spot', new InstancedBufferAttribute(spot, 4));
  geometry.instanceCount = count;
  const { uTime, uRain, uBend, uBendZ } = ctx.uniforms;
  const uCalm: IUniform<number> = { value: 1 };
  particles.add('splashes', 0, geometry, {
    uniforms: { uTime, uRain, uBend, uBendZ, uCalm },
    vertexShader: /* glsl */ `
      attribute vec4 spot;
      uniform float uTime;
      uniform float uRain;
      uniform float uBend;
      uniform float uBendZ;
      uniform float uCalm;
      varying vec2 vCorner;
      varying float vAge;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        float clock = uTime / (0.16 + 0.12 * spot.z) + spot.w;
        float turn = mod(floor(clock), 512.0);
        vAge = fract(clock);
        vec2 at = fract(spot.xy + vec2(0.7549, 0.5698) * turn);
        float nearest = cameraPosition.z - 2.5;
        float z = nearest - mod(nearest - at.y * ${REACH.toFixed(1)}, ${REACH.toFixed(1)});
        float x = (at.x * 2.0 - 1.0) * ${(ROAD.halfWidth + 1.5).toFixed(1)};
        float ground = abs(x) > ${ROAD.halfWidth.toFixed(1)} ? ${ROAD.kerbHeight.toFixed(2)} : 0.0;
        float size = (0.05 + 0.06 * spot.z) * (0.4 + 0.9 * vAge);
        vec4 view = viewMatrix * vec4(x + uBend * (z - uBendZ) * (z - uBendZ), ground + 0.005, z, 1.0);
        view.xy += vec2(position.x, position.y * 1.5) * size;
        gl_Position = projectionMatrix * view;
        vCorner = position.xy;
        vSeed = spot.w;
        vAlpha = uCalm * smoothstep(${REACH.toFixed(1)}, 12.0, -view.z) * (1.0 - vAge);
        if (spot.z * ${FULL_RAIN.toFixed(1)} > uRain) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying float vAge;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        // A crown that opens and falls apart into beads.
        float height = vCorner.y * 1.2;
        float wall = exp(-pow((abs(vCorner.x) - 0.25 - 0.6 * vAge * (0.4 + height)) * 7.0, 2.0));
        float rim = smoothstep(1.0 - 0.6 * vAge, 0.0, height);
        float beads = mix(1.0, step(0.45, fract(sin(floor(vCorner.y * 6.0 + vSeed * 31.0) * 91.7) * 437.5)), vAge);
        float foot = exp(-vCorner.x * vCorner.x * 5.0 - vCorner.y * 14.0) * (1.0 - vAge);
        gl_FragColor = vec4(vec3(0.62, 0.58, 0.5), (wall * rim * beads + foot) * vAlpha * 0.5 * softness(0.02));
      }
    `,
  });
  return ({ sim }) => {
    // At speed the splashes blur away.
    uCalm.value = 1 - 0.8 * sim.feel.speed;
  };
}
