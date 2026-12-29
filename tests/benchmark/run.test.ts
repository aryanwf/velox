import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BenchmarkHost } from '../../src/benchmark/run';
import { FixedClock } from '../../src/core/loop';

const shown = vi.hoisted(() => ({ kept: [] as string[], compare: false, failed: 0 }));
vi.mock('../../src/benchmark/screen', () => ({
  padPresses: () => () => [],
  runningBox: () => ({ show() {}, remove() {} }),
  resultScreen: vi.fn(),
  failedBox: () => shown.failed++,
}));
vi.mock('../../src/benchmark/setup', () => ({
  VERSION: 'abc',
  leave: vi.fn(),
  page: { options: { quality: 'high', width: 1920, height: 1080, warmup: 0.2, seconds: 0.5, get compare() { return shown.compare; }, settle: 0, trials: [] }, carry: { results: [], machine: null, restarted: false } },
}));

afterEach(() => vi.unstubAllGlobals());

/** Drives the first scene on a stand-in for the game, and returns what it hands to the second. */
async function drive(during: (game: { sim: { mode: string }; ui: { view: { session: object | null } } }, frame: number) => void) {
  const queue: ((now: number) => void)[] = [];
  vi.stubGlobal('requestAnimationFrame', (next: (now: number) => void) => queue.push(next));
  vi.stubGlobal('location', { pathname: '/', replace: vi.fn() });
  vi.stubGlobal('navigator', { userAgent: 'test' });
  vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600, devicePixelRatio: 1 });
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
  shown.kept = [];
  vi.stubGlobal('sessionStorage', { setItem: (_: string, text: string) => shown.kept.push(text), getItem: () => shown.kept.at(-1) ?? null });
  const view = { session: null as object | null, results: null };
  const game = {
    sim: { mode: 'menu' },
    ui: {
      view,
      actions: {
        enter: () => {
          game.sim.mode = 'playing';
          view.session = { grid: { event: { id: 'boulevard-sprint' } } };
        },
        launch() {},
        pause() {},
      },
    },
  };
  let frames = 0;
  const clock = new FixedClock(() => {});
  const preferences = { cameraView: 'chase' };
  /** The camera of every picture, and the second of the race it shows. */
  const pictures: [view: string, at: number][] = [];
  const host = {
    canvas: { style: {}, getContext: () => ({ getExtension: () => null }), addEventListener() {} },
    clock,
    preferences,
    restart: () => {
      clock.reset();
      game.sim.mode = 'menu';
      view.session = null;
    },
    drawFrame: () => {
      pictures.push([preferences.cameraView, clock.time]);
      during(game, ++frames);
    },
    game,
    render: { gpu: 'a chip', stats: { drawCalls: 1, triangles: 3 } },
    uniforms: { uResolution: { value: { x: 1920, y: 1080 } } },
  } as unknown as BenchmarkHost;
  vi.resetModules();
  const { benchmark } = await import('../../src/benchmark/run');
  benchmark!.run(host);
  for (let now = 16; queue.length > 0 && now < 60_000; now += 16) queue.shift()!(now);
  return { ...JSON.parse(shown.kept.at(-1)!).results[0], frames, pictures };
}

describe('a scene of the benchmark', () => {
  it('is a normal result when the race runs to the end of the measurement', async () => {
    const result = await drive(() => {});
    expect(result.problem).toBeNull();
    expect(result.measured.seconds).toBeCloseTo(0.5);
    expect(result.measured.fps).toBeCloseTo(62.5);
  });

  it('drives the city again from the driver\'s seat, over the same stretch of road', async () => {
    const result = await drive(() => {});
    expect(result.seat.problem).toBeNull();
    expect(result.seat.measured.seconds).toBeCloseTo(result.measured.seconds);
    expect(result.seat.measured.frames).toBe(result.measured.frames);
    const of = (view: string) => (result.pictures as [string, number][]).filter(([seen]) => seen === view).map(([, at]) => at);
    expect(of('cockpit')).toEqual(of('chase'));
    // All from behind first, so that drive is as it was without the second.
    expect((result.pictures as [string, number][]).map(([seen]) => seen)).toEqual([...of('chase').map(() => 'chase'), ...of('cockpit').map(() => 'cockpit')]);
  });

  it('marks the drive from the driver\'s seat alone when that one goes wrong', async () => {
    const { frames } = await drive(() => {});
    const result = await drive((game, frame) => frame === frames - 5 && (game.sim.mode = 'paused'));
    expect(result.problem).toBeNull();
    expect(result.seat.problem).toContain('not a normal result');
  });

  it('is marked when the game gets paused', async () => {
    const result = await drive((game, frame) => frame === 25 && (game.sim.mode = 'paused'));
    expect(result.problem).toContain('not a normal result');
    expect(result.frames).toBe(25);
    expect(result.seat.problem).toContain('not driven');
  });

  it('says so on screen when a comparison throws', async () => {
    shown.compare = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal('location', { pathname: '/' });
    vi.stubGlobal('navigator', { userAgent: 'test' });
    const host = {
      canvas: { style: {}, getContext: () => { throw new Error('gone'); } },
      game: { ui: { actions: { pause() {} } } },
      drawFrame() {},
    } as unknown as BenchmarkHost;
    vi.resetModules();
    const { benchmark } = await import('../../src/benchmark/run');
    benchmark!.run(host);
    await new Promise((resolve) => setTimeout(resolve));
    expect(shown.failed).toBe(1);
    shown.compare = false;
  });

  it('is marked when the race is left', async () => {
    const result = await drive((game, frame) => frame === 5 && (game.ui.view.session = null));
    expect(result.problem).toContain('not a normal result');
    expect(result.measured).toBeNull();
  });
});
