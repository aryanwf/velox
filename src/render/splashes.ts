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
  const { uTime, uRain, uShelter, uBend, uBendZ } = ctx.uniforms;
  const uCalm: IUniform<number> = { value: 1 };
  particles.add('splashes', 0, geometry, {
    uniforms: { uTime, uRain, uShelter, uBend, uBendZ, uCalm },
    vertexShader: /* glsl */ `
      attribute vec4 spot;
      uniform float uTime;
      uniform float uRain;
      uniform vec2 uShelter;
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
        vSeed = fract(spot.w * 7.13 + turn * 0.61803);
        // Mostly tiny, now and then a fat drop.
        float size = (0.022 + 0.11 * pow(vSeed, 4.0) + 0.03 * spot.z) * (0.4 + 0.9 * vAge);
        vec4 view = viewMatrix * vec4(x + uBend * (z - uBendZ) * (z - uBendZ), ground + 0.005, z, 1.0);
        float lean = (fract(vSeed * 43.7) - 0.5) * 1.1;
        view.xy += vec2(position.x * (0.7 + 0.8 * fract(vSeed * 91.3)) + lean * position.y, position.y * (0.8 + 1.4 * fract(vSeed * 23.9))) * size;
        gl_Position = projectionMatrix * view;
        vCorner = position.xy;
        vAlpha = uCalm * smoothstep(${REACH.toFixed(1)}, 12.0, -view.z) * (1.0 - vAge) * (0.25 + 0.75 * fract(vSeed * 57.1));
        if (z > uShelter.x && z < uShelter.y) vAlpha = 0.0;
        if (spot.z * ${FULL_RAIN.toFixed(1)} > uRain) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying float vAge;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        // A handful of beads thrown up and out, over a flash where the drop hit.
        float light = exp(-vCorner.x * vCorner.x * 9.0 - vCorner.y * 9.0) * (1.0 - vAge) * (1.0 - vAge);
        int beads = 1 + int(fract(vSeed * 71.9) * 6.0);
        for (int i = 0; i < beads; i++) {
          float h = fract(vSeed * (17.3 + float(i) * 7.7) + float(i) * 0.37);
          float side = (fract(h * 5.77 + vSeed) - 0.5) * 1.5;
          vec2 at = vec2(side * (0.4 + vAge), (0.5 + 0.7 * h) * 3.4 * vAge * (1.0 - vAge));
          vec2 d = (vCorner - at) * vec2(1.0, 0.8);
          light += exp(-dot(d, d) * (260.0 + 300.0 * h)) * 1.3;
        }
        gl_FragColor = vec4(vec3(0.62, 0.58, 0.5), min(light, 1.0) * vAlpha * 0.55 * softness(0.02));
      }
    `,
  });
  return ({ sim }) => {
    // At speed the splashes blur away.
    uCalm.value = 1 - 0.8 * sim.feel.speed;
  };
}
