/** The results of a run, and the text that the player copies. */
import type { Comparison } from './comparison';
import { isStandard, SCENES, type Options } from './plan';
import { refreshSteps, type Spread } from './stats';

/** What a run was made on. */
export interface Machine {
  /** The git commit of the game. */
  readonly version: string;
  readonly chip: string;
  readonly browser: string;
  /** Screen refresh rate in Hz, from frames on which nothing was drawn. */
  readonly refresh: number | null;
  readonly window: readonly [width: number, height: number];
  readonly pixelRatio: number;
  /** What the scene is drawn at, which the quality preset sets from the drawing resolution. */
  readonly scene: readonly [width: number, height: number];
}

export interface CardTimes extends Spread {
  /** Frames with a complete and trustworthy result. */
  readonly frames: number;
  /** Average milliseconds per frame of every pass. */
  readonly passes: Readonly<Record<string, number>>;
}

export interface Measured {
  /** Simulated seconds that were measured. */
  readonly seconds: number;
  readonly frames: number;
  readonly fps: number;
  readonly low: number;
  readonly frame: Spread;
  /** Main thread per frame. */
  readonly cpu: Spread;
  /** Null where the browser does not offer it. */
  readonly card: CardTimes | null;
  readonly calls: number;
  readonly triangles: number;
}

/** One drive of a scene. */
export interface Drive {
  /** Why there is nothing, or less than there should be. */
  readonly problem: string | null;
  readonly measured: Measured | null;
}

export interface SceneResult extends Drive {
  /** Of a comparison, which then has no `measured`. */
  readonly comparison?: Comparison | null;
  /** The same scene driven again from the driver's seat, where the plan asks for that. */
  readonly seat?: Drive;
  readonly id: string;
  readonly restarted: boolean;
}

export function browserName(agent: string): string {
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows'
    : /Mac OS X/.test(agent) ? 'macOS' : /CrOS/.test(agent) ? 'ChromeOS' : /Linux/.test(agent) ? 'Linux' : 'unknown system';
  const found = [['Edge', /Edg\/([\d.]+)/], ['Opera', /OPR\/([\d.]+)/], ['Firefox', /Firefox\/([\d.]+)/], ['Chrome', /Chrome\/([\d.]+)/], ['Safari', /Version\/([\d.]+).*Safari/]]
    .map(([name, pattern]) => [name as string, (pattern as RegExp).exec(agent)?.[1]] as const)
    .find(([, version]) => version !== undefined);
  // Browsers report no more than the major version, the rest is zeros.
  return `${found ? `${found[0]} ${found[1]!.replace(/(\.0)+$/, '')}` : 'Unknown browser'} on ${system}`;
}

const ms = (value: number) => value.toFixed(1);
const pair = ({ median, p95 }: Spread) => `${ms(median)} / ${ms(p95)}`;
export const triangleText = (triangles: number) => (triangles >= 1e6 ? `${(triangles / 1e6).toFixed(2)} M` : `${Math.round(triangles / 1e3)} k`);

/** The passes that cost the card most, biggest first. */
export const biggest = (passes: Readonly<Record<string, number>>, count = 6): [string, number][] =>
  Object.entries(passes).filter(([, time]) => time >= 0.005).sort((a, b) => b[1] - a[1]).slice(0, count);

export const cardText = (card: CardTimes | null): string =>
  card === null ? 'not offered by this browser' : card.frames === 0 ? 'no usable result' : pair(card);

/** What to say about a scene beside its numbers. */
export function remarks(result: SceneResult, refresh: number | null): string[] {
  const out: string[] = [];
  if (result.problem) out.push(result.problem);
  if (result.restarted) out.push('driven again because the tab was hidden');
  const m = result.measured;
  if (!m) return out;
  if (m.card && m.card.frames < m.frames / 2) out.push(`card time from only ${m.card.frames} of ${m.frames} frames`);
  const steps = refreshSteps(m.frame.median, refresh);
  if (steps === 1) out.push(`held back by the ${refresh} Hz screen: compare processor and card time`);
  else if (steps) out.push(`frames are tied to the refreshes of the ${refresh} Hz screen, one every ${steps}: compare processor and card time`);
  return out;
}

/** The drives of a scene as rows of their own: the one from behind the car, then any from the driver's seat. */
export function drives(results: readonly SceneResult[]): { name: string; shows: string; result: SceneResult }[] {
  return results.flatMap((result) => {
    const scene = SCENES.find((s) => s.id === result.id);
    const name = scene?.name ?? result.id;
    const shows = scene?.shows ?? '';
    const behind = { name, shows, result };
    if (!result.seat) return [behind];
    return [behind, { name: `${name} from the driver's seat`, shows, result: { id: result.id, restarted: false, ...result.seat } }];
  });
}

/** What the numbers were measured on. */
export function headerLines(title: string, machine: Machine, options: Options, startedOver: boolean): string[] {
  const { window: [width, height], scene: [sceneWidth, sceneHeight] } = machine;
  const lines = [
    `${title}, version ${machine.version}`,
    `Quality ${options.quality}, automatic resolution off, drawn at ${options.width}x${options.height} (scene ${sceneWidth}x${sceneHeight}), window ${width}x${height} at ${+machine.pixelRatio.toFixed(2)}x`,
    `Chip: ${machine.chip}`,
    `${machine.browser}, screen ${machine.refresh === null ? 'refresh rate unknown' : `${machine.refresh} Hz`}`,
  ];
  if (!isStandard(options)) {
    lines.push(`NOT A STANDARD RUN (${options.width}x${options.height}, ${options.seconds} s measured after ${options.warmup} s): do not compare`);
  }
  if (options.trials.length > 0) lines.push(`Options on trial were on, from the address: ${options.trials.join(', ')}. This is not the game as it is.`);
  if (startedOver) lines.push('The run was started over: what an earlier page of it had left was too old.');
  return lines;
}

export function reportText(machine: Machine, options: Options, results: readonly SceneResult[], startedOver = false): string {
  const lines = headerLines('Velox benchmark', machine, options, startedOver);
  for (const { name: scene, shows, result } of drives(results)) {
    const name = shows ? `${scene} (${shows})` : scene;
    const notes = remarks(result, machine.refresh);
    const m = result.measured;
    if (m) {
      lines.push(`${name}: ${m.fps.toFixed(1)} fps, 1% low ${m.low.toFixed(1)} | frame ${pair(m.frame)} ms | processor ${pair(m.cpu)} ms | card ${cardText(m.card)}${m.card?.frames ? ' ms' : ''} | ${Math.round(m.calls)} draws, ${triangleText(m.triangles)} triangles`);
      const passes = biggest(m.card?.passes ?? {});
      if (passes.length > 0) lines.push(`  card by pass, ms: ${passes.map(([pass, time]) => `${pass} ${time.toFixed(2)}`).join(', ')}`);
    } else lines.push(`${name}: not measured`);
    if (notes.length > 0) lines.push(`  note: ${notes.join('; ')}`);
  }
  lines.push('Times are median / 95 % per frame. Processor: the game\'s code and handing commands to the browser.');
  return lines.join('\n');
}
