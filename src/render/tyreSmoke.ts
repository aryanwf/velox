import { DynamicDrawUsage, InstancedBufferAttribute, type IUniform } from 'three';
import { lerpState, type FrameInfo, type GameContext } from '../core/types';
import type { Ground, GroundSampler } from './ground';
import { quadGeometry, type Particles } from './particles';
import { ROAD_GLSL, type StreetUniforms } from './surfaces';
import type { VehicleBoxes } from './vehicleBoxes';

const COUNTS = { low: 110, medium: 240, high: 480, ultra: 700 } as const;
const LIFE = 1.9;
/** Puffs per second from one wheel in a full slide. */
const RATE = 60;

/**
 * Smoke from sliding tyres. It hangs in the air where it was made, so unlike the spray it is remembered: each puff is
 * written once into a ring of instances and then moves in the shader. A jump in time leaves no smoke.
 */
export function createTyreSmoke(
  ctx: GameContext,
  particles: Particles,
  boxes: VehicleBoxes,
  street: StreetUniforms,
  sample: GroundSampler,
): (frame: FrameInfo) => void {
  const count = COUNTS[ctx.quality.name];
  const born = new Float32Array(count * 4).fill(-1000);
  const drift = new Float32Array(count * 4);
  const geometry = quadGeometry();
  const bornAttribute = new InstancedBufferAttribute(born, 4).setUsage(DynamicDrawUsage);
  const driftAttribute = new InstancedBufferAttribute(drift, 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute('born', bornAttribute);
  geometry.setAttribute('drift', driftAttribute);
  geometry.instanceCount = count;
  const { uTime, uPath, uPathZ, uPuddleMap } = ctx.uniforms;
  const uAny: IUniform<number> = { value: 0 };
  particles.add('smoke', 1, geometry, {
    uniforms: { uTime, uPath, uPathZ, uPuddleMap, uAny, uStreetB: street.uStreetB },
    vertexShader: /* glsl */ `
      /** Place and time of birth. */
      attribute vec4 born;
      /** Velocity and strength. */
      attribute vec4 drift;
      uniform float uTime;
      uniform float uAny;
      ${ROAD_GLSL}
      uniform samplerCube uStreetB;
      varying vec2 vCorner;
      varying vec2 vWisp;
      varying vec3 vLight;
      varying float vAlpha;
      void main() {
        float t = uTime - born.w;
        float age = t / ${LIFE.toFixed(1)};
        vCorner = vec2(position.x, position.y * 2.0 - 1.0);
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vAlpha = 0.0;
        vLight = vec3(0.0);
        vWisp = vec2(0.0);
        if (uAny < 0.5 || age < 0.0 || age >= 1.0) return;
        // Air stops it quickly; then it only rises and spreads.
        vec3 p = born.xyz + drift.xyz * (1.0 - exp(-2.5 * t)) / 2.5 + vec3(0.0, 0.45 * t, 0.0);
        p = nsrPlaced(p);
        float radius = 0.22 + 1.5 * sqrt(age);
        vec4 view = viewMatrix * vec4(p, 1.0);
        float turn = born.w * 7.0 + age;
        vec2 c = vec2(vCorner.x * cos(turn) - vCorner.y * sin(turn), vCorner.x * sin(turn) + vCorner.y * cos(turn));
        view.xy += c * radius;
        gl_Position = projectionMatrix * view;
        vWisp = vec2(fract(born.w * 3.7), fract(born.w * 5.3) - 0.07 * t);
        vec3 above = textureLod(uStreetB, vec3(0.0, 1.0, -0.4), 5.0).rgb + textureLod(uStreetB, vec3(0.4, 0.4, -1.0), 5.0).rgb;
        vLight = min(above, vec3(3.0)) * 0.62 + vec3(0.035);
        // Smoke is white: it evens out the colour of what lights it.
        vLight = mix(vLight, vec3(dot(vLight, vec3(0.3, 0.55, 0.15))), 0.65);
        vAlpha = drift.w * smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.6) * smoothstep(0.8, 2.6, -view.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying vec2 vWisp;
      varying vec3 vLight;
      varying float vAlpha;
      uniform sampler2D uPuddleMap;
      void main() {
        float r = dot(vCorner, vCorner);
        float wisp = texture2D(uPuddleMap, vCorner * 0.1 + vWisp).r * 0.6 + texture2D(uPuddleMap, vCorner * 0.27 - vWisp).r * 0.4;
        // Thin at the rim, or a few puffs on their own look like discs.
        float rim = max(1.0 - r, 0.0);
        float shape = 1.4 * rim * rim * smoothstep(0.22, 0.75, wisp + 0.25 * rim);
        // Billows: light from above on the thick parts, shade between them. Many thin puffs, never one solid wall.
        float billow = clamp(0.62 + 0.55 * wisp + 0.22 * vCorner.y, 0.4, 1.25);
        gl_FragColor = vec4(vLight * billow, min(0.42 * shape * vAlpha, 0.3) * softness(0.6));
      }
    `,
  });

  const ground: Ground = { snow: 0, water: 0, rubber: 0 };
  const owed = [0, 0, 0, 0];
  let next = 0;
  let latest = -1000;
  let made = 0;
  ctx.bus.on('origin:shift', ({ dz }) => {
    for (let i = 2; i < born.length; i += 4) born[i]! += dz;
    bornAttribute.needsUpdate = true;
  });
  /** Evenly spread numbers; a puff looks the same whenever its turn comes. */
  const spread = (k: number) => ((made * k) % 1) - 0.5;

  return (frame) => {
    uAny.value = frame.time - latest < LIFE ? 1 : 0;
    if (frame.dt <= 0 || frame.dt > 0.25) return;
    const { player } = frame.sim;
    const { s, x: heroX, yaw } = lerpState(player, frame.alpha);
    const heroZ = ctx.space.toZ(s);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const axles = boxes.wheels[0]!;
    let wrote = false;
    for (let w = 0; w < 4; w++) {
      const wheel = player.wheels?.[w];
      if (!wheel) return;
      const load = 'load' in wheel ? Math.min(1.5, Number(wheel.load)) : 1;
      const lx = w % 2 === 0 ? -axles.x : axles.x;
      const lz = w < 2 ? axles.y : axles.z;
      const x = heroX + lx * cos + lz * sin;
      const z = heroZ - lx * sin + lz * cos;
      sample(ctx.space.toS(z), x, ground);
      const heat = Math.max(0, wheel.slip - 0.3) * 1.4 * load * ground.rubber * (1 - 0.85 * ground.water);
      if (heat < 0.03) {
        owed[w] = 0;
        continue;
      }
      owed[w]! += Math.min(1, heat) * RATE * frame.dt;
      while (owed[w]! >= 1) {
        owed[w]!--;
        made++;
        // Dragged along in the wake of the car for a while.
        born.set([x + spread(0.618) * 0.3, 0.12, z + spread(0.755) * player.speed * frame.dt, frame.time], next * 4);
        drift.set([spread(0.57) * 1.6, 0.5 + spread(0.33) * 0.5, -player.speed * 0.62 + spread(0.29), Math.min(1, 0.5 + heat) * (1 - 0.8 * ground.water)], next * 4);
        next = (next + 1) % count;
        latest = frame.time;
        wrote = true;
      }
    }
    if (!wrote) return;
    uAny.value = 1;
    bornAttribute.needsUpdate = true;
    driftAttribute.needsUpdate = true;
  };
}
