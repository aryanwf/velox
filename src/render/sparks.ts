import { DynamicDrawUsage, InstancedBufferAttribute, type IUniform } from 'three';
import type { FrameInfo, GameContext } from '../core/types';
import { shutterAt } from './motionBlur';
import { quadGeometry, type Particles } from './particles';
import { ROAD_GLSL } from './surfaces';

const COUNT = { low: 160, medium: 280, high: 420, ultra: 640 } as const;
/** Seconds that the longest one glows. */
const LIFE = 0.95;
/** Share of its height that a spark keeps each time it hits the road. */
const BOUNCE = 0.34;
/** Metres from the player within which other cars' contacts are worth showing. */
const REACH = 120;

/**
 * Sparks from metal on metal: hair-thin, white-hot at the head and orange at the tail. They are drawn after the motion
 * blur, which would drag them along with the road behind them and turn each into a flat shard.
 *
 * Each is written once, when it flies off, and then follows a path that depends on the time of the simulation alone. So
 * they stand still in the pause and in photo mode, and come back in a replay with the contacts that it reports again.
 */
export function createSparks(ctx: GameContext, particles: Particles): (frame: FrameInfo) => void {
  const count = COUNT[ctx.quality.name];
  const { bus } = ctx;
  let rng = ctx.rng.fork('sparks');
  /** Place on the straight street, in render space, and the time it flew off. */
  const born = new Float32Array(count * 4).fill(-1000);
  /** Metres per second to the right, up and along the street, and how hot it is. */
  const flight = new Float32Array(count * 4);
  const geometry = quadGeometry();
  const bornAttribute = new InstancedBufferAttribute(born, 4).setUsage(DynamicDrawUsage);
  const flightAttribute = new InstancedBufferAttribute(flight, 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute('born', bornAttribute);
  geometry.setAttribute('flight', flightAttribute);
  geometry.instanceCount = 0;
  const { uPath, uPathZ } = ctx.uniforms;
  const uNow: IUniform<number> = { value: 0 };
  const uShutter: IUniform<number> = { value: 0 };
  particles.add('sparks', 3, geometry, {
    uniforms: { uPath, uPathZ, uNow, uShutter },
    vertexShader: /* glsl */ `
      attribute vec4 born;
      attribute vec4 flight;
      /** Time of the simulation. */
      uniform float uNow;
      uniform float uShutter;
      uniform vec2 uResolution;
      ${ROAD_GLSL}
      varying vec2 vCorner;
      varying float vHeat;
      varying float vLight;
      const float G = 9.81;

      /** Where it is so many seconds after it flew off, with up to three hops. */
      vec3 pathAt(float t) {
        float up = flight.y;
        float lands = (up + sqrt(up * up + 2.0 * G * born.y)) / G;
        float y = born.y + up * t - 0.5 * G * t * t;
        float from = lands;
        float hop = (G * lands - up) * ${BOUNCE.toFixed(2)};
        for (int i = 0; i < 3 && t > from; i++) {
          float at = t - from;
          y = hop * at - 0.5 * G * at * at;
          from += 2.0 * hop / G;
          hop *= ${BOUNCE.toFixed(2)};
        }
        // Air slows something this light within a few metres.
        float way = (1.0 - exp(-1.6 * t)) / 1.6;
        return vec3(born.x + flight.x * way, max(y, 0.012), born.z + flight.z * way);
      }

      void main() {
        float age = uNow - born.w;
        float life = ${LIFE.toFixed(2)} * (0.45 + 0.55 * fract(flight.w * 13.7));
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vCorner = vec2(position.x, position.y);
        vHeat = vLight = 0.0;
        if (age < 0.0 || age >= life) return;
        // As long as its flight while the shutter is open. The eye keeps something this bright a little longer.
        float seen = max(uShutter, 0.004) + 0.008;
        vec4 head = viewMatrix * vec4(nsrPlaced(pathAt(age)), 1.0);
        vec4 tail = viewMatrix * vec4(nsrPlaced(pathAt(max(age - seen, 0.0))), 1.0);
        float near = min(-head.z, -tail.z);
        if (near < 0.35) return;
        vec4 a = projectionMatrix * tail;
        vec4 b = projectionMatrix * head;
        vec2 streak = (b.xy / b.w - a.xy / a.w) * uResolution * 0.5;
        float pixels = length(streak);
        vec2 along = pixels > 0.01 ? streak / pixels : vec2(1.0, 0.0);
        vec4 clip = mix(a, b, position.y);
        // A millimetre and a half. Never thinner than a pixel, but fainter instead.
        float width = 0.0015 * projectionMatrix[1][1] * uResolution.y * 0.5 / max(clip.w, 0.1);
        float shown = clamp(width, 0.75, 2.2);
        vec2 off = vec2(-along.y, along.x) * position.x * shown + along * (position.y * 2.0 - 1.0) * 0.8;
        clip.xy += off / (uResolution * 0.5) * clip.w;
        gl_Position = clip;
        float left = 1.0 - age / life;
        vHeat = left * (0.6 + 0.4 * fract(flight.w * 7.1));
        // Short streaks are brighter: the same light on fewer pixels.
        vLight = floor(flight.w) * 0.01 * pow(left, 0.7) * min(1.0, width / 0.75 + 0.25) * clamp(26.0 / (pixels + 6.0), 0.35, 1.6) * smoothstep(0.35, 0.9, near);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying float vHeat;
      varying float vLight;
      void main() {
        // 0 at the tail, 1 at the head.
        float at = vCorner.y;
        float across = 1.0 - vCorner.x * vCorner.x;
        float heat = clamp(vHeat * 0.75 + 0.55 * at - 0.2, 0.0, 1.0);
        vec3 color = mix(vec3(1.0, 0.24, 0.03), vec3(1.0, 0.62, 0.2), smoothstep(0.0, 0.55, heat));
        color = mix(color, vec3(1.0, 0.95, 0.82), smoothstep(0.5, 0.95, heat));
        float light = vLight * across * smoothstep(0.0, 0.25, at) * (0.25 + 0.75 * at * at);
        gl_FragColor = vec4(color * light * softness(0.02), 0.0);
      }
    `,
    // Light on top of the picture. Bloom gives the hottest ones their glow.
    premultipliedAlpha: true,
  });

  let next = 0;
  let pending = 0;
  let latest = -1000;
  let written = false;
  let seen = 0;
  let sim: FrameInfo['sim'] | null = null;

  /** `burst` is 0 for scraping and up to 1 for a hard hit. */
  const throwOne = (s: number, x: number, speed: number, burst: number) => {
    const i = next;
    next = (next + 1) % count;
    // Value by value: a scrape throws sparks in every step, and two lists for each would be garbage.
    const at = i * 4;
    born[at] = x;
    born[at + 1] = rng.range(0.25, 0.75);
    born[at + 2] = ctx.space.toZ(s + rng.range(-0.15, 0.15));
    born[at + 3] = sim!.time;
    const light = Math.round(100 * rng.range(5, 13));
    flight[at] = -Math.sign(x) * rng.range(0, 1) * (1.5 + burst * 5) + rng.range(-1, 1) * (1 + burst * 3);
    flight[at + 1] = rng.range(0.4, 3) + burst * rng.range(0, 6);
    // They keep part of the speed of the car, and fall behind it.
    flight[at + 2] = -speed * rng.range(0.35, 0.95);
    flight[at + 3] = light + rng.range(0, 0.99);
    latest = sim!.time;
    written = true;
  };

  bus.on('game:contact', ({ impact, slide, x, s, player }) => {
    if (!sim || (!player && Math.abs(s - sim.player.s) > REACH)) return;
    // Scraping throws sparks at a steady rate per step, hits all at once.
    pending += Math.min(3, slide * 0.05) + (impact > 2.5 ? Math.min(140, impact * 8) : 0);
    const speed = player ? sim.player.speed : sim.player.speed * 0.6;
    for (; pending >= 1; pending--) throwOne(s, x, speed, Math.min(1, impact / 15));
  });
  bus.on('origin:shift', ({ dz }) => {
    for (let i = 2; i < born.length; i += 4) born[i]! += dz;
    written = true;
  });
  bus.on('game:reset', () => {
    for (let i = 3; i < born.length; i += 4) born[i] = -1000;
    rng = ctx.rng.fork('sparks');
    next = pending = 0;
    latest = -1000;
    written = true;
  });

  return (frame) => {
    sim = frame.sim;
    // A new run, a replay or a rewind puts time back. What flew off later has not happened, and must not return.
    if (sim.time < seen) {
      latest = -1000;
      for (let i = 3; i < born.length; i += 4) {
        if (born[i]! > sim.time + 0.001) born[i] = -1000;
        else latest = Math.max(latest, born[i]!);
      }
      written = true;
    }
    seen = sim.time;
    uNow.value = sim.time;
    uShutter.value = shutterAt(frame, ctx.settings.motionBlur);
    // Nothing is drawn while none glows. Time also runs backwards, when a replay starts or the player rewinds.
    const age = sim.time - latest;
    geometry.instanceCount = age >= 0 && age < LIFE ? count : 0;
    if (!written) return;
    written = false;
    bornAttribute.needsUpdate = flightAttribute.needsUpdate = true;
  };
}
