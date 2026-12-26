import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments } from 'three';
import { LAYER } from '../core/stages';
import type { FrameInfo, GameContext } from '../core/types';

const COUNT = 320;
const LIFE = 0.75;
const GRAVITY = 9.8;

/** Streaks thrown off by impacts and scraping. Their path is a function of time, so frozen frames repeat exactly. */
export function createSparks(ctx: GameContext): (frame: FrameInfo) => void {
  const { bus, scene, surfaces, space } = ctx;
  let rng = ctx.rng.fork('sparks');
  const born = new Float64Array(COUNT).fill(-10);
  /** s, x, y and velocity in the same order, per spark. */
  const start = new Float64Array(COUNT * 3);
  const velocity = new Float32Array(COUNT * 3);
  const heat = new Float32Array(COUNT);
  let next = 0;
  let pending = 0;
  let now = 0;

  const positions = new Float32Array(COUNT * 6);
  const colors = new Float32Array(COUNT * 6);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage));
  geometry.setAttribute('color', new BufferAttribute(colors, 3).setUsage(DynamicDrawUsage));
  const material = surfaces.bend(
    new LineBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
  );
  const lines = new LineSegments(geometry, material);
  lines.name = 'sparks';
  lines.frustumCulled = false;
  lines.layers.set(LAYER.DETAIL);
  scene.add(lines);

  const throwOne = (s: number, x: number, speed: number, burst: number) => {
    const i = next;
    next = (next + 1) % COUNT;
    born[i] = now;
    start[i * 3] = s;
    start[i * 3 + 1] = x;
    start[i * 3 + 2] = rng.range(0.3, 0.8);
    // They trail behind the point of contact but keep part of its speed.
    velocity[i * 3] = speed * rng.range(0.35, 0.85);
    velocity[i * 3 + 1] = -Math.sign(x) * rng.range(0, 1) * (1.5 + burst * 5) + rng.range(-1, 1) * (1 + burst * 3);
    velocity[i * 3 + 2] = rng.range(0.8, 3.5) + burst * rng.range(0, 6);
    heat[i] = rng.range(0.6, 1.2);
  };

  let sim: FrameInfo['sim'] | null = null;
  bus.on('game:contact', ({ impact, slide, x, s, player }) => {
    if (!sim) return;
    now = sim.time;
    if (!player && Math.abs(s - sim.player.s) > 120) return;
    // Scraping throws sparks at a steady rate per step, hits all at once.
    pending += Math.min(1.1, slide * 0.016) + (impact > 2.5 ? Math.min(110, impact * 6) : 0);
    const speed = player ? sim.player.speed : sim.player.speed * 0.6;
    for (; pending >= 1; pending--) throwOne(s, x, speed, Math.min(1, impact / 15));
  });
  bus.on('game:reset', () => {
    born.fill(-10);
    rng = ctx.rng.fork('sparks');
    next = pending = 0;
  });

  return (frame) => {
    sim = frame.sim;
    const time = sim.time;
    let alive = false;
    for (let i = 0; i < COUNT; i++) {
      const age = time - (born[i] as number);
      const on = age >= 0 && age < LIFE;
      alive ||= on;
      const fade = on ? (1 - age / LIFE) ** 2 * (heat[i] as number) * 5 : 0;
      for (let end = 0; end < 2; end++) {
        const o = (i * 2 + end) * 3;
        const t = Math.max(0, age - end * 0.022);
        const vy = velocity[i * 3 + 2] as number;
        // One bounce off the road is enough to read as a spark.
        const flight = Math.max(0.05, (2 * vy) / GRAVITY + 0.15);
        const hop = t % flight;
        const y = (start[i * 3 + 2] as number) * Math.max(0, 1 - t * 2.5) + (vy * hop - 0.5 * GRAVITY * hop * hop) * (t > flight ? 0.35 : 1);
        positions[o] = on ? (start[i * 3 + 1] as number) + (velocity[i * 3 + 1] as number) * t : 0;
        positions[o + 1] = on ? Math.max(0.02, y) : -10;
        positions[o + 2] = on ? space.toZ((start[i * 3] as number) + (velocity[i * 3] as number) * t) : 0;
        colors[o] = fade * 1.6;
        colors[o + 1] = fade * 0.75;
        colors[o + 2] = fade * 0.25;
      }
    }
    // Not hidden: the shader has to be built at start-up, not at the first crash.
    geometry.setDrawRange(0, alive ? COUNT * 2 : 0);
    if (!alive) return;
    geometry.attributes['position']!.needsUpdate = true;
    geometry.attributes['color']!.needsUpdate = true;
  };
}
