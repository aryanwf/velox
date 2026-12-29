import type { Online } from './online';
import type { Stage } from './stages';
import type { GameMode } from './types';

export interface DebugState {
  readonly ready: boolean;
  readonly frozen: boolean;
  readonly time: number;
  readonly mode: GameMode;
  readonly stage: Stage;
  readonly wiping: boolean;
  readonly speedKmh: number;
  readonly position: { readonly s: number; readonly x: number };
  readonly traffic: readonly { readonly id: number; readonly s: number; readonly x: number; readonly type: number }[];
  readonly score: number;
  readonly crashes: number;
  readonly fps: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly textures: number;
  readonly programs: number;
  readonly gpu: string;
  readonly errors: readonly string[];
}

export interface BenchResult {
  readonly frames: number;
  /** CPU plus GPU time per frame; the GPU is drained after each one. */
  readonly msMean: number;
  readonly msP95: number;
}

/** window.__game: the contract for screenshots and automated checks. */
export interface DebugApi {
  readonly state: DebugState;
  /** Race rooms, for the console and the scripts that count a race in one. */
  readonly online: Online;
  /** Steps to simulation time `t`, restarting when `t` is in the past, renders once and freezes. */
  stepTo(t: number): DebugState;
  resume(): void;
  /** Lets the game steer the player's car, also in a race started from the menus. */
  drive(on: boolean): void;
  /** Development builds only. */
  setStage(stage: number, wipe?: boolean): void;
  bench(frames?: number): BenchResult;
}

declare global {
  interface Window {
    __game?: DebugApi;
  }
}

/** Collects console errors, uncaught errors and rejections from page start. */
export function captureErrors(): string[] {
  const errors: string[] = [];
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
    original(...args);
  };
  window.addEventListener('error', (e) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(`Unhandled rejection: ${String(e.reason)}`));
  return errors;
}
