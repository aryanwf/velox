import type { Preferences } from '../core/preferences';
import { ratingClass, type Figure } from '../core/ui';

export type Units = Preferences['units'];

const MILE = 1609.344;

export const speedValue = (metresPerSecond: number, units: Units): number =>
  Math.round(Math.abs(metresPerSecond) * (units === 'mph' ? 3600 / MILE : 3.6));

export const speedUnit = (units: Units): string => (units === 'mph' ? 'mph' : 'km/h');

export const thousands = (value: number): string => Math.floor(value).toLocaleString('en-US');

export const longDistance = (metres: number, units: Units): string =>
  units === 'mph' ? `${(metres / MILE).toFixed(1)} mi` : `${(metres / 1000).toFixed(1)} km`;

/** 1:23.4, or 1:23 without tenths. */
export function clock(seconds: number, tenths = true): string {
  const t = Math.max(0, tenths ? Math.floor(seconds * 10 + 1e-6) / 10 : Math.floor(seconds));
  const minutes = Math.floor(t / 60);
  const rest = t - minutes * 60;
  return `${minutes}:${tenths ? rest.toFixed(1).padStart(4, '0') : String(Math.floor(rest)).padStart(2, '0')}`;
}

/** Lap times: 1:23.456 */
export function lapTime(seconds: number): string {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  return `${Math.floor(ms / 60_000)}:${((ms % 60_000) / 1000).toFixed(3).padStart(6, '0')}`;
}

/** Against another time: -0.214 is faster. */
export const delta = (seconds: number, digits = 3): string => `${seconds < 0 ? '-' : '+'}${Math.abs(seconds).toFixed(digits)}`;

/** The class and the rating within it: Street 372 */
export const ratingText = (rating: number): string => `${ratingClass(rating)} ${Math.round(rating)}`;

/** How many times the player may still go back; null is without limit. */
export const rewindsText = (left: number | null): string => (left === null ? 'Rewind as often as you like' : left === 0 ? 'No rewinds' : `${left} rewind${left === 1 ? '' : 's'}`);

export function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 0 : n % 10;
  return `${n}${tail === 1 ? 'st' : tail === 2 ? 'nd' : tail === 3 ? 'rd' : 'th'}`;
}

export function figure({ value, unit }: Figure, units: Units): string {
  switch (unit) {
    case 'metres': return longDistance(value, units);
    case 'seconds': return clock(value);
    case 'speed': return `${speedValue(value, units)} ${speedUnit(units)}`;
    case 'percent': return `${Math.round(value * 100)} %`;
    case 'place': return ordinal(value);
    case 'credits': return `${thousands(value)} cr`;
    default: return thousands(value);
  }
}
