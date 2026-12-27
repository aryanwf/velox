/** The arithmetic and the text of `?benchmark=compare`: every option on trial against the game as it is. */
import { TRIALS, type TrialName } from '../core/trials';
import { isStandard, SCENES, type Options } from './plan';
import { headerLines, type Machine, type SceneResult } from './report';
import { averageFps, lowFps, mean, percentile, refreshSteps } from './stats';

export interface Variant {
  readonly name: string;
  readonly trials: readonly TrialName[];
}

/** The game as it is, each option alone, and all of them together. */
export const VARIANTS: readonly Variant[] = [
  { name: 'today', trials: [] },
  ...TRIALS.map(({ name }) => ({ name, trials: [name] })),
  { name: 'all', trials: TRIALS.map(({ name }) => name) },
];

/**
 * The blocks of one scene: there and back, so that a steady drift, as from heat and clock speeds, counts alike for every
 * variant. The first and the last are today's.
 */
export const BLOCKS: readonly Variant[] = [...VARIANTS, ...[...VARIANTS].reverse()];

/** One drive over the stretch of a scene. */
export interface Block {
  readonly variant: string;
  /** Milliseconds per frame, see trimmedMean. Null where the card gave no times. */
  readonly card: number | null;
  /** Frames that the card gave a time for. */
  readonly cardFrames: number;
  readonly cpu: number;
  /** Milliseconds between the measured frames. */
  readonly intervals: readonly number[];
  /** Metres along the road at the end. */
  readonly s: number;
}

export interface Values {
  readonly card: number | null;
  readonly cpu: number;
  readonly fps: number;
  readonly low: number;
}

export type Measure = keyof Values;

export interface Row {
  readonly name: string;
  /** Card and processor time: the mean of the two blocks. Frame rates: over the frames of both. */
  readonly value: Values;
  /** How far the two blocks lie apart. */
  readonly apart: Values;
  /** The typical frame of each block, milliseconds. */
  readonly frames: readonly number[];
}

export interface Comparison {
  readonly rows: readonly Row[];
  /** Whether every block ended at the same place on the road. */
  readonly sameRoad: boolean;
  /** Some card time is from less than half of the frames of its block. */
  readonly thin: boolean;
}

/** The mean without the slowest hundredth. Not the median: some options do their work in every second frame only. */
export function trimmedMean(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return mean(sorted.slice(0, sorted.length - Math.floor(sorted.length / 100)));
}

const valuesOf = ({ card, cpu, intervals }: Block): Values => ({ card, cpu, fps: averageFps(intervals), low: lowFps(intervals) });
const median = (values: readonly number[]) => percentile(Float64Array.from(values).sort(), 0.5);

/** Null when a variant has not been driven twice. */
export function compare(blocks: readonly Block[]): Comparison | null {
  const rows: Row[] = [];
  for (const { name } of VARIANTS) {
    const pair = blocks.filter((block) => block.variant === name && block.intervals.length > 0);
    if (pair.length !== 2) return null;
    const [a, b] = pair.map(valuesOf) as [Values, Values];
    const both = pair.flatMap((block) => block.intervals);
    const card = a.card === null || b.card === null ? null : (a.card + b.card) / 2;
    rows.push({
      name,
      value: { card, cpu: (a.cpu + b.cpu) / 2, fps: averageFps(both), low: lowFps(both) },
      apart: { card: card === null ? null : Math.abs(a.card! - b.card!), cpu: Math.abs(a.cpu - b.cpu), fps: Math.abs(a.fps - b.fps), low: Math.abs(a.low - b.low) },
      frames: pair.map((block) => median(block.intervals)),
    });
  }
  return {
    rows,
    sameRoad: blocks.every((block) => Math.abs(block.s - blocks[0]!.s) < 0.01),
    thin: blocks.some((block) => block.card !== null && block.cardFrames < block.intervals.length / 2),
  };
}

/** A difference no larger than this never counts. */
export const FLOOR = { card: 0.1, cpu: 0.2, fps: 1, low: 2 } as const;

/** Whether a variant differs from today by no more than either of them differs from itself. */
export const withinNoise = (row: Row, today: Row, measure: Measure): boolean =>
  Math.abs(row.value[measure]! - today.value[measure]!) <= Math.max(FLOOR[measure], today.apart[measure]!, row.apart[measure]!);

const MEASURES: readonly (readonly [Measure, string, number])[] = [['card', 'card ms', 2], ['cpu', 'processor ms', 2], ['fps', 'fps', 1], ['low', '1% low', 1]];

export const HEADINGS = MEASURES.map(([, heading]) => heading);

const change = (value: number, digits: number) => {
  const text = value.toFixed(digits);
  return Number(text) >= 0 ? `+${text.replace('-', '')}` : text;
};

/** The cells of a row: the value, and for all but today the difference to it, marked with ~ within noise. */
export function cells(row: Row, today: Row): string[] {
  return MEASURES.map(([measure, , digits]) => {
    const value = row.value[measure];
    if (value === null) return '-';
    const shown = value.toFixed(digits);
    if (row === today || today.value[measure] === null) return shown;
    return `${shown} (${withinNoise(row, today, measure) ? '~' : ''}${change(value - today.value[measure]!, digits)})`;
  });
}

/** How far today's two blocks lie apart. */
export const noiseCells = (today: Row): string[] => MEASURES.map(([measure, , digits]) => today.apart[measure]?.toFixed(digits) ?? '-');

/**
 * The variants whose frames waited for the screen, so that their frame rate says nothing. Up to 6 refreshes a frame: on a
 * fast screen even 4 or more are an ordinary frame time.
 */
export const tied = ({ rows }: Comparison, refresh: number | null): string[] =>
  rows.filter((row) => row.frames.some((frame) => refreshSteps(frame, refresh, 6) !== null)).map((row) => row.name);

export function sceneNotes(result: SceneResult, refresh: number | null): string[] {
  const out: string[] = [];
  if (result.problem) out.push(result.problem);
  if (result.restarted) out.push('driven again because the tab was hidden');
  const found = result.comparison;
  if (!found) return out;
  if (!found.sameRoad) out.push('the blocks did not end at the same place on the road, so they cannot be compared');
  if (found.thin) out.push('some card times are from less than half of the frames');
  const waiting = tied(found, refresh);
  if (waiting.length > 0) out.push(`frames were tied to the ${refresh} Hz screen (${waiting.join(', ')}): fps and 1% low say nothing there, go by card and processor time`);
  return out;
}

export const EXPLANATION = 'In brackets: the difference to today. ~ means within noise: no larger than what the two runs of today, or of that variant, differ by. noise: how far the two runs of today lie apart.';
export const WHICH_IS_BETTER = 'Choose by card and processor time (lower is better). fps and 1% low (higher is better) can be limited by the screen\'s refresh.';
export const CLOCK_NOTE = 'On a lightly loaded card the clock may drop, which can make savings look smaller.';
export const NO_CARD = 'No card times: this browser offers no card timer, or it gave none. Go by processor time and fps.';

export const optionsText = (): string => `Variants: ${TRIALS.map(({ name, about }) => `${name} = ${about}`).join('; ')}; all = all of them.`;

const line = (name: string, values: readonly string[]) => `${name.padEnd(9)}${values.map((value) => `${value} `.padEnd(16)).join('')}`.trimEnd();

export function comparisonText(machine: Machine, options: Options, results: readonly SceneResult[], startedOver: boolean, pictures: boolean): string {
  const lines = headerLines('Velox comparison', machine, options, startedOver);
  lines.push(optionsText(), EXPLANATION, WHICH_IS_BETTER);
  if (!isStandard(options)) lines.push(`Testing run: ${options.settle} s settling before each block.`);
  for (const result of results) {
    const scene = SCENES.find((s) => s.id === result.id);
    lines.push('', scene ? `${scene.name} (${scene.shows})` : result.id);
    const rows = result.comparison?.rows;
    if (rows) {
      const today = rows[0]!;
      lines.push(line('', HEADINGS), ...rows.map((row) => line(row.name, cells(row, today))), line('noise', noiseCells(today)));
    } else lines.push('not measured');
    const notes = sceneNotes(result, machine.refresh);
    if (notes.length > 0) lines.push(`note: ${notes.join('; ')}`);
  }
  lines.push('');
  if (results.some((result) => result.comparison?.rows.some((row) => row.value.card === null))) lines.push(NO_CARD);
  if (!pictures) lines.push('There are no pictures: this browser could not keep them.');
  lines.push(CLOCK_NOTE);
  return lines.join('\n');
}
