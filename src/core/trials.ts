/**
 * Cheaper ways of drawing that are being tried out: `?trial=scale75,msaa2`. Off unless the address asks, never saved.
 * The benchmark's comparison takes its variants from this list.
 */
export const TRIALS = [
  { name: 'scale75', about: 'the scene at 75 % per side at most, enlarged and sharpened' },
  { name: 'msaa2', about: '2 samples per pixel instead of 4' },
  { name: 'probe2', about: 'reflections on paint and glass redrawn half as often' },
  { name: 'simple', about: 'simpler walls and props in the road mirror and in reflections on paint and glass' },
] as const;

export type TrialName = (typeof TRIALS)[number]['name'];

export type Trials = ReadonlySet<TrialName>;

/** The options that the address names, in the order of the list. Unknown names are ignored. */
export function parseTrials(search: string): Trials {
  const asked = new URLSearchParams(search).getAll('trial').flatMap((value) => value.split(','));
  return new Set(TRIALS.map(({ name }) => name).filter((name) => asked.includes(name)));
}
