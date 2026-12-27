import { ASSISTS, type Assist, type Assists } from '../../core/preferences';
import type { Figure } from '../../core/ui';
import { DIFFICULTIES, type EventDef } from '../events';
import type { Outcome } from '../modes/rules';
import type { Save } from '../save';

/** Share of the first prize by place. */
const BY_PLACE = [1, 0.62, 0.42, 0.28, 0.2, 0.15];
const PER_NEAR_MISS = 15;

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
function success(event: EventDef, { headline, won }: Outcome): number {
  if (event.par === undefined) return won ? 1 : 0.25;
  const ratio = event.parLower ? event.par / Math.max(1e-6, headline.value) : headline.value / event.par;
  // An arrest after a long chase still leaves a large bounty.
  return Math.min(won ? 1.5 : 0.25, Math.max(0, (ratio - 0.6) / 0.4));
}

/** Pays for a finished event: adds credits and reputation to the save and lists what for. */
export function reward(save: Save, event: EventDef, outcome: Outcome, record: boolean, nearMisses: number, bonus: number): Figure[] {
  if (!outcome.counts) return [];
  const { place } = outcome;
  const share = place ? (BY_PLACE[place.now - 1] ?? 0.1) : success(event, outcome);
  const prize = Math.round(event.reward * share);
  const list: { label: string; value: number }[] = [
    { label: place ? `Place ${place.now}` : 'Prize', value: prize },
    { label: 'Difficulty and assists', value: Math.round(prize * bonus) },
    { label: 'Near misses', value: nearMisses * PER_NEAR_MISS },
    { label: 'New best', value: record ? Math.round(event.reward * 0.1) : 0 },
  ].filter((r) => r.value > 0);
  const credits = list.reduce((sum, r) => sum + r.value, 0);
  const reputation = Math.round((event.reward / 40) * share * (1 + bonus));
  save.credits += credits;
  save.reputation += reputation;
  return [...list.map((r) => ({ ...r, unit: 'credits' as const })), ...(reputation > 0 ? [{ label: 'Reputation', value: reputation, unit: 'points' as const }] : [])];
}
