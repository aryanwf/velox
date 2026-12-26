import type { QualityName } from './config';
import { MAX_STAGE, toStage, type Stage } from './stages';

export type HudMode = 'full' | 'speed' | 'off';

export interface UrlParams {
  readonly seed: number;
  readonly stage: Stage;
  readonly autodrive: boolean;
  /** Step to this simulation time and freeze. Null runs live. */
  readonly t: number | null;
  /** 'speed' is the reel's HUD: the km/h readout alone. */
  readonly hud: HudMode;
  readonly quality: QualityName;
  /** Frozen wipe: line position 0..1, with `stage` on the left and `wipeFrom` on the right. */
  readonly wipe: number | null;
  readonly wipeFrom: Stage;
}

const QUALITIES: readonly QualityName[] = ['low', 'medium', 'high', 'ultra'];

export function parseParams(search: string): UrlParams {
  const q = new URLSearchParams(search);
  const num = (key: string): number | null => {
    const raw = q.get(key);
    if (raw === null || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  };
  const stage = toStage(num('stage') ?? MAX_STAGE);
  const t = num('t');
  const wipe = num('wipe');
  return {
    seed: Math.trunc(num('seed') ?? 1),
    stage,
    autodrive: q.get('autodrive') === '1',
    t: t === null ? null : Math.max(0, t),
    hud: q.get('hud') === '0' ? 'off' : q.get('hud') === 'speed' ? 'speed' : 'full',
    quality: QUALITIES.find((name) => name === q.get('quality')) ?? 'high',
    wipe: wipe === null ? null : Math.min(1, Math.max(0, wipe)),
    wipeFrom: toStage(num('wipeFrom') ?? Math.max(0, stage - 1)),
  };
}
