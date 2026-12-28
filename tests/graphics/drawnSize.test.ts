import { PerspectiveCamera, Scene, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import type { GameContext } from '../../src/core/types';
import { distinctSizes, drawnSize, DrawnPart, scaledSize } from '../../src/render/drawnSize';
import type { Particles } from '../../src/render/particles';
import { Pipeline } from '../../src/render/pipeline';
import { RESOLUTION_STEPS } from '../../src/render/resolution';
import { StandIns } from '../../src/render/standIns';
import type { RoadUniforms } from '../../src/render/surfaces';
import { VehicleBoxes } from '../../src/render/vehicleBoxes';

const SCREEN = { width: 1920, height: 1080 };
const steps = (canvas = SCREEN, capped = false) => RESOLUTION_STEPS.map((step) => drawnSize(canvas, 'high', capped, step));

describe('the size that the scene is drawn at', () => {
  it('follows the preset, the governor and the cap', () => {
    expect(drawnSize(SCREEN, 'high', false, 1)).toEqual(SCREEN);
    expect(drawnSize(SCREEN, 'high', false, 0.56)).toEqual({ width: 1075, height: 605 });
    expect(drawnSize(SCREEN, 'low', false, 1)).toEqual({ width: 1344, height: 756 });
    // A small canvas has pixels to spare, up to the preset's own scale.
    expect(drawnSize({ width: 960, height: 540 }, 'ultra', false, 1)).toEqual({ width: 1152, height: 648 });
    // The cap is a limit, not a factor, and a step is a share of it.
    expect(drawnSize(SCREEN, 'high', true, 1)).toEqual({ width: 1440, height: 810 });
    expect(drawnSize(SCREEN, 'medium', true, 1)).toEqual({ width: 1440, height: 810 });
    expect(drawnSize(SCREEN, 'low', true, 1)).toEqual({ width: 1344, height: 756 });
    expect(drawnSize(SCREEN, 'high', true, 0.87)).toEqual({ width: 1253, height: 705 });
  });

  it('never goes below half of the canvas per side', () => {
    const widths = (quality: 'high' | 'medium' | 'low', capped: boolean) => RESOLUTION_STEPS.map((step) => Math.round((drawnSize(SCREEN, quality, capped, step).width / SCREEN.width) * 100));
    expect(widths('high', false)).toEqual([100, 87, 75, 65, 56]);
    expect(widths('high', true)).toEqual([75, 65, 56, 50, 50]);
    expect(widths('medium', false)).toEqual([85, 74, 64, 55, 50]);
    expect(widths('low', false)).toEqual([70, 61, 53, 50, 50]);
    expect(widths('low', true)).toEqual(widths('low', false));
  });

  it('is never larger at a lower step than at full', () => {
    for (const capped of [false, true]) {
      const [full, ...lower] = steps({ width: 1367, height: 769 }, capped);
      for (const { width, height } of lower) {
        expect(width).toBeLessThanOrEqual(full!.width);
        expect(height).toBeLessThanOrEqual(full!.height);
      }
    }
  });

  it('has one mirror for steps that give the same one', () => {
    const mirrors = distinctSizes(steps(SCREEN, true).map((size) => scaledSize(size, 0.5)));
    expect(mirrors).toEqual([{ width: 720, height: 405 }, { width: 627, height: 353 }, { width: 540, height: 304 }, { width: 480, height: 270 }]);
    expect(scaledSize({ width: 1, height: 1 }, 0.25)).toEqual({ width: 1, height: 1 });
  });
});

describe('the part of a buffer that is drawn into', () => {
  it('keeps the buffer and names the last pixel of the part', () => {
    const target = new WebGLRenderTarget(1, 1);
    let disposed = 0;
    target.addEventListener('dispose', () => disposed++);
    const part = new DrawnPart();
    part.set({ width: 100, height: 50 }, { width: 100, height: 50 }, target);
    // The first size: three.js throws away the one it was made with.
    expect(disposed).toBe(1);
    expect(part.share.value.toArray()).toEqual([1, 1]);
    expect(part.last.value.toArray()).toEqual([0.995, 0.99]);
    // Nothing is moved at full size.
    expect(part.nudge.value.toArray()).toEqual([0, 0]);
    part.set({ width: 56, height: 28 }, { width: 100, height: 50 }, target);
    expect(disposed).toBe(1);
    expect([target.width, target.height]).toEqual([100, 50]);
    expect(target.viewport.toArray()).toEqual([0, 0, 56, 28]);
    expect(target.scissor.toArray()).toEqual([0, 0, 56, 28]);
    expect(target.scissorTest).toBe(true);
    expect(part.share.value.toArray()).toEqual([0.56, 0.56]);
    // Never past the centre, in the coarser numbers of a shader too.
    expect(Math.fround(part.last.value.x)).toBe(part.last.value.x);
    expect(part.last.value.x).toBeLessThan(55.5 / 100);
    expect(part.last.value.x).toBeCloseTo(55.5 / 100, 6);
    expect(part.nudge.value.x).toBeCloseTo(1 / 32 / 56, 12);
  });
});

/** Every render target that hangs on this object, however deep. */
function targetsOf(object: unknown, seen = new Set<unknown>(), found: WebGLRenderTarget[] = []): WebGLRenderTarget[] {
  if (typeof object !== 'object' || object === null || seen.has(object)) return found;
  seen.add(object);
  if (object instanceof WebGLRenderTarget) found.push(object);
  else for (const value of Object.values(object)) targetsOf(value, seen, found);
  return found;
}

function pipelineFor() {
  const renderer = new Proxy(
    { getPixelRatio: () => 1 },
    { get: (target, name) => (name in target ? target[name as keyof typeof target] : () => {}), set: () => true },
  ) as unknown as WebGLRenderer;
  const value = <T>(v: T) => ({ value: v });
  const ctx = {
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    quality: { name: 'high', msaa: 4, reflectionScale: 0.5 },
    rng: new Rng(1),
    uniforms: {
      uTime: value(0), uBend: value(0), uBendZ: value(0), uPath: value(null), uPathZ: value(0), uWetness: value(0),
      uPuddleMap: value(null), uReflectionMap: value(null as unknown),
    },
  } as unknown as GameContext;
  const road = { uReflectionDepth: value(null) } as unknown as RoadUniforms;
  const pipeline = new Pipeline(renderer, ctx, road, new VehicleBoxes(), {} as Particles, new StandIns(ctx.scene));
  const resize = (step: number, capped = false) => {
    const all = steps(SCREEN, capped);
    pipeline.resize(all[RESOLUTION_STEPS.indexOf(step as 1)]!, all, SCREEN.width, SCREEN.height, capped || step < 1);
  };
  return { pipeline, resize };
}

describe('a step of the resolution', () => {
  it('throws no buffer away and makes none', () => {
    const { pipeline, resize } = pipelineFor();
    resize(1);
    const targets = targetsOf(pipeline);
    expect(targets.length).toBeGreaterThan(20);
    const sizes = () => targets.map(({ width, height }) => `${width}x${height}`);
    const before = sizes();
    let disposed = 0;
    for (const target of targets) target.addEventListener('dispose', () => disposed++);
    for (const step of [0.87, 0.75, 0.65, 0.56, 0.65, 0.87, 1]) resize(step);
    expect(disposed).toBe(0);
    expect(sizes()).toEqual(before);
    expect(targetsOf(pipeline)).toHaveLength(targets.length);
  });

  it('sharpens only an enlarged picture that is capped or lowered, and needs no other buffer for it', () => {
    const { pipeline, resize } = pipelineFor();
    resize(1);
    expect(pipeline.sharpened).toBe(false);
    const targets = targetsOf(pipeline).length;
    resize(0.87);
    expect(pipeline.sharpened).toBe(true);
    expect(targetsOf(pipeline)).toHaveLength(targets);
    resize(1, true);
    expect(pipeline.sharpened).toBe(true);
    // A small canvas may be drawn larger than it is: nothing to enlarge.
    const small = { width: 640, height: 360 };
    pipeline.resize(small, [small], 640, 360, true);
    expect(pipeline.sharpened).toBe(false);
  });

  it('allocates at the capped size', () => {
    const { pipeline, resize } = pipelineFor();
    resize(1, true);
    const scene = targetsOf(pipeline).find((target) => target.samples === 4)!;
    expect([scene.width, scene.height]).toEqual([1440, 810]);
    resize(0.56, true);
    expect([scene.width, scene.height]).toEqual([1440, 810]);
    expect(scene.viewport.toArray()).toEqual([0, 0, 960, 540]);
    resize(1);
    expect([scene.width, scene.height]).toEqual([1920, 1080]);
  });
});
