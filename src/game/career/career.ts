import { ASSISTS, type Assist, type Assists } from '../../core/preferences';
import type { Figure } from '../../core/ui';
import { DIFFICULTIES, type EventDef } from '../events';
import type { Outcome } from '../modes/rules';
import type { Save } from '../save';

/** Share of the first prize by place. The last ones get enough to go on; winning is worth more than twice as much. */
const BY_PLACE = [1, 0.8, 0.65, 0.55, 0.47, 0.4, 0.35, 0.32];
/** For reaching the end in modes without places. */
const AT_LEAST = 0.3;
const PER_NEAR_MISS = 12.5;
const PAID_NEAR_MISSES = 40;
/** Reputation for a win at no bonus. Events under three minutes give less. */
const REPUTATION = 58;
/** A good lap in the wet is this much slower. */
const WET = 1.06;

/** For each aid the stronger of two settings. ASSISTS lists the most help first. */
export function mostHelp(a: Assists, b: Assists): Assists {
  const stronger = (Object.keys(ASSISTS) as Assist[]).map((name) => {
    const order: readonly string[] = ASSISTS[name];
    return [name, order.indexOf(a[name]) <= order.indexOf(b[name]) ? a[name] : b[name]];
  });
  return Object.fromEntries(stronger) as Assists;
}

/** Extra pay for driving without a net, as a share of the prize. */
export function bonusOf(difficultyId: string | null, assists: Assists): number {
  const level = DIFFICULTIES.find((d) => d.id === difficultyId)?.level ?? 0.5;
  const help =
    (assists.abs === 'off' ? 0.05 : 0) + (assists.traction === 'off' ? 0.05 : 0) + (assists.stability === 'off' ? 0.05 : 0) +
    (assists.steering === 'simulation' ? 0.15 : assists.steering === 'normal' ? 0.05 : 0) + (assists.gearbox === 'automatic' ? 0 : 0.05) + (assists.rewind === 'off' ? 0.05 : 0);
  return Math.round((0.5 * level + help) * 100) / 100;
}

/** Why an event is still closed, or null. */
export const lockOf = ({ reputation }: EventDef, save: Save): string | null =>
  save.reputation >= reputation ? null : `Needs ${reputation} reputation. You have ${save.reputation}.`;

/** How well the goal was reached, 0..1, for modes without places. */
function success(event: EventDef, { headline, won }: Outcome, wet: boolean): number {
  if (!won) return 0;
  if (event.par === undefined) return 1;
  const ratio = event.parLower ? (event.par * (wet ? WET : 1)) / Math.max(1e-6, headline.value) : headline.value / event.par;
  return Math.min(1.25, Math.max(AT_LEAST, (ratio - 0.6) / 0.4));
}

/** How much of the pay for a new best is due, 0..1: all of it for a first result or one that is a tenth better, less for less. */
export const gainOf = (value: number, old: number | undefined): number => (old === undefined ? 1 : Math.min(1, Math.abs(value - old) / Math.max(1e-6, Math.abs(old)) / 0.1));

/** Pays for a finished event, with `gain` from gainOf: adds credits and reputation to the save and lists what for. */
export function reward(save: Save, event: EventDef, outcome: Outcome, gain: number, nearMisses: number, bonus: number, wet = false): Figure[] {
  // Credits that are not a number would be read as a new player's at the next start.
  if (!outcome.counts || !Number.isFinite(outcome.headline.value)) return [];
  const { place } = outcome;
  const share = place ? (BY_PLACE[place.now - 1] ?? BY_PLACE.at(-1)!) : success(event, outcome, wet);
  if (share === 0) return [];
  const prize = Math.round(event.reward * share);
  const list: { label: string; value: number }[] = [
    { label: place ? `Place ${place.now}` : 'Prize', value: prize },
    { label: 'Difficulty and assists', value: Math.round(prize * bonus) },
    { label: 'Near misses', value: Math.round(Math.min(PAID_NEAR_MISSES, nearMisses) * PER_NEAR_MISS) },
    { label: 'New best', value: Math.round(event.reward * 0.1 * gain) },
  ].filter((r) => r.value > 0);
  const credits = list.reduce((sum, r) => sum + r.value, 0);
  const reputation = Math.round(REPUTATION * Math.min(1, event.minutes / 3) * share * (1 + bonus));
  save.credits += credits;
  save.reputation += reputation;
  return [...list.map((r) => ({ ...r, unit: 'credits' as const })), ...(reputation > 0 ? [{ label: 'Reputation', value: reputation, unit: 'points' as const }] : [])];
}
