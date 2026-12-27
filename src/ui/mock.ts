import type { SimState } from '../core/types';
import { SHIPPED, type CarStat, type Dashboard, type EventInfo, type MapMarker, type ResultsView, type SessionView, type TrackInfo, type TuningGroup, type UiActions, type UiView } from '../core/ui';

/**
 * Invented values for every part of the contract, so that a screen can be designed before its system exists.
 * ?mock=1, development builds only.
 */

/** Every switch, except the hovercar's. */
export const mockShipped = { ...(Object.fromEntries(Object.keys(SHIPPED).map((k) => [k, true])) as typeof SHIPPED), boost: false };

let sim: SimState | null = null;

/** Keeps the simulation at hand, and sets what a short look at the HUD does not reach by itself. */
export function mockSim(state: SimState): void {
  sim = state;
  if (state.mode === 'playing') state.player.damage = 0.35;
}

const loop = (radius: (angle: number) => number): (readonly [number, number])[] =>
  Array.from({ length: 90 }, (_, i) => {
    const angle = (i / 90) * Math.PI * 2;
    return [Math.cos(angle) * radius(angle) * 1.25, Math.sin(angle) * radius(angle)] as const;
  });

const track = (id: string, name: string, metres: number, summary: string, radius: (angle: number) => number): TrackInfo =>
  ({ id, name, metres, summary, shape: { closed: true, points: loop(radius) } });
const tracks: TrackInfo[] = [
  // The id of the route the page is on, so that it starts without a reload.
  track('boulevard', 'Harbour loop', 4310, 'Two long straights and a slow chicane under the cranes.', (a) => 400 + 130 * Math.sin(3 * a) + 60 * Math.cos(2 * a)),
  track('arcade', 'Arcade mile', 1640, 'Tight and bumpy between the shopping streets.', (a) => 300 + 90 * Math.cos(4 * a) + 70 * Math.sin(a)),
  { ...track('lake', 'Lake road', 5120, 'Ice on the shore, deep snow beside the road.', (a) => 420 + 150 * Math.sin(2 * a) + 80 * Math.cos(5 * a)), map: 'snow' },
  { ...track('pass', 'North pass', 9400, 'Six lanes and long bends.', (a) => 520 + 90 * Math.cos(3 * a)), map: 'highway' },
  track('ring', 'Outer ring', 7820, 'Flat out, with one corner that matters.', (a) => 500 + 60 * Math.sin(2 * a + 1)),
];

const event = (id: string, name: string, summary: string, trackId: string, laps: number, ratingLimit: number, reward: number, locked: string | null = null): EventInfo => ({
  id, name, summary, modeId: 'race', trackId, laps, opponents: 7, ratingLimit, reward, locked,
  best: id === 'opener' ? { label: 'Best finish', value: 2, unit: 'place' } : null,
});
const events: EventInfo[] = [
  event('opener', 'Opening night', 'A short race to learn the circuit.', 'boulevard', 3, 400, 4000),
  event('shops', 'Closing time', 'Narrow streets, wet stone, no room to pass.', 'arcade', 6, 550, 6500),
  event('ring', 'Ring sprint', 'The fastest road in the city.', 'ring', 4, 700, 9000),
  event('final', 'Works trophy', 'The best cars and the best drivers.', 'boulevard', 10, 850, 25000, 'Win Ring sprint first.'),
];

function dashboard({ player }: SimState): Dashboard {
  const kmh = Math.abs(player.speed) * 3.6;
  const gear = Math.min(6, 1 + Math.floor(kmh / 45));
  const rpm = Math.min(8200, 2600 + ((kmh - (gear - 1) * 45) / 45) * 5200);
  const tyre = (temperature: number, wear: number, slip = 0) => ({ temperature, ideal: [75, 100] as const, wear, slip });
  return {
    rpm, redline: 7600, maxRpm: 8500, shiftAt: 7200, gear,
    abs: player.brake > 0.5, traction: player.throttle > 0.9, stability: false,
    tyres: [tyre(84, 0.15), tyre(108, 0.3), tyre(81, 0.1, 0.8), tyre(62, 0.45)],
  };
}

function race(real: SessionView, state: SimState): SessionView {
  const at = state.player.s / tracks[0]!.metres + 0.12;
  const markers: MapMarker[] = [0.05, 0.03, -0.02, -0.045, -0.08, -0.1].map((d) => ({ at: at + d, kind: 'rival' }));
  return {
    ...real,
    place: { now: 3, of: 8 },
    lap: { now: 2, of: 3 },
    scored: false,
    gap: { ahead: 1.24, behind: 0.62 },
    dashboard: dashboard(state),
    timing: { current: 41.2 + state.time, last: 88.412, best: 87.93, split: { lap: 2, number: 1, seconds: 29.871, delta: -0.214 } },
    map: { track: tracks[0]!, markers: [...markers, { at, kind: 'player' }] },
    rewind: { left: 3, suggested: state.time > 2, active: false },
  };
}

const field: readonly (readonly [string, string, number])[] = [
  ['Ines Varga', 'GT', 398], ['Tomas Brandt', 'Rally saloon', 391], ['You', 'Street car', 372], ['Aiko Moreau', 'Rally saloon', 388],
  ['Sam Okafor', 'Rally hatch', 365], ['Lena Fischer', 'GT', 379], ['Nuno Reis', 'Rally hatch', 351], ['Petra Lind', 'Muscle coupe', 340],
];
const entrants = field.map(([name, car, rating], i) => ({ place: i + 1, name, car, rating, player: name === 'You' }));

/** Pretends to be the race rules: the grid stands until it is launched. */
let gridUp = false;
export const mockActions = (real: UiActions): UiActions => ({
  ...real,
  enter() {
    real.start('free');
    real.pause();
    gridUp = true;
  },
  launch() {
    gridUp = false;
    real.resume();
  },
  quit() {
    gridUp = false;
    real.quit();
  },
  bonus: () => 0.15,
  tune() {},
  resetTuning() {},
});

function raceResults(real: ResultsView): ResultsView {
  return {
    ...real,
    title: 'Opening night',
    place: { now: 3, of: 8 },
    headline: { label: 'Race time', value: 268.914, unit: 'seconds', record: false },
    rewinds: 2,
    nextDifficulty: 'ruthless',
    standings: entrants.map((e, i) => ({ ...e, seconds: i === 7 ? null : 264.02 + i * 2.447, bestLap: 86.9 + i * 0.41 })),
    figures: real.figures.slice(2, 3),
    rewards: [
      { label: 'Third place', value: 2200, unit: 'credits' },
      { label: 'Assists and difficulty', value: 330, unit: 'credits' },
    ],
  };
}

const LABELS = ['Top speed', 'Acceleration', 'Braking', 'Cornering'];
const carStats = (speed: number, sprint: number, stop: number, grip: number): CarStat[] => [
  { label: LABELS[0]!, value: speed / 340, text: `${speed} km/h` },
  { label: LABELS[1]!, value: 1 - sprint / 10, text: `${sprint.toFixed(1)} s` },
  { label: LABELS[2]!, value: 1 - stop / 60, text: `${stop} m` },
  { label: LABELS[3]!, value: grip / 1.8, text: `${grip.toFixed(2)} g` },
];
const base = carStats(248, 5.1, 36, 1.02);
const kits = (id: string, label: string, summary: string, names: readonly string[], step: readonly [number, number, number, number]) => ({
  id, label, summary,
  options: names.map((name, i) => ({
    id: `${id}${i}`, label: name, fitted: i === 0, price: i === 0 ? null : 900 * i * i + 600, rating: 372 + i * 34,
    stats: carStats(248 + step[0] * i, 5.1 - step[1] * i, 36 - step[2] * i, 1.02 + step[3] * i),
  })),
});
const upgrades = [
  kits('engine', 'Engine', 'More power, higher revs.', ['Stock', 'Street camshaft', 'Race engine'], [14, 0.5, 0, 0]),
  kits('tyres', 'Tyres', 'Grip everywhere, wet or dry.', ['Stock', 'Sport', 'Semi-slick', 'Slick'], [0, 0.2, 2, 0.09]),
  kits('brakes', 'Brakes', 'Shorter stops, less fading.', ['Stock', 'Vented', 'Carbon'], [0, 0, 4, 0]),
  kits('suspension', 'Suspension', 'Less roll, and more to tune.', ['Stock', 'Sport', 'Coilovers'], [0, 0, 1, 0.05]),
  kits('drivetrain', 'Drivetrain', 'Faster shifts, less loss.', ['Stock', 'Close ratio', 'Sequential'], [3, 0.3, 0, 0]),
  kits('weight', 'Weight', 'Takes out what a race car does not need.', ['Stock', 'Stripped', 'Carbon panels'], [2, 0.3, 2, 0.04]),
];
const tuned = (id: string, label: string, unit: string, min: number, max: number, step: number, value: number, low: string, high: string, locked: string | null = null) =>
  ({ id, label, unit, min, max, step, value, stock: value, ends: [low, high] as const, locked });
const tuning: TuningGroup[] = [
  { id: 'tyres', label: 'Tyre pressure', help: 'Lower grips better when cold and wears faster.', items: [tuned('pf', 'Front', 'bar', 1.4, 3, 0.05, 2.1, 'More grip', 'Less drag'), tuned('pr', 'Rear', 'bar', 1.4, 3, 0.05, 2.05, 'More grip', 'Less drag')] },
  { id: 'gears', label: 'Gearing', help: 'Short gears pull harder. Long gears reach a higher speed.', items: [tuned('final', 'Final drive', '', 2.5, 5.5, 0.05, 3.7, 'Top speed', 'Acceleration'), tuned('g1', 'First gear', '', 2, 4.5, 0.05, 3.2, 'Longer', 'Shorter', 'Needs a close ratio gearbox.')] },
  { id: 'springs', label: 'Springs', help: 'Stiff springs react faster and dislike bumps.', items: [tuned('sf', 'Front', 'N/mm', 40, 180, 2, 78, 'Softer', 'Stiffer'), tuned('sr', 'Rear', 'N/mm', 40, 180, 2, 84, 'Softer', 'Stiffer')] },
];

export function mockView(real: UiView): UiView {
  return {
    get modes() {
      const more = (id: string, name: string, summary: string) => ({ id, name, summary, best: null });
      return [
        ...real.modes,
        more('race', 'Street race', 'Three laps against seven drivers.'),
        more('time', 'Time trial', 'Alone against the clock.'),
        more('pursuit', 'Pursuit', 'Stay ahead of the police for as long as you can.'),
      ];
    },
    get replay() {
      return real.replay ?? null;
    },
    get photo() {
      return real.photo ?? false;
    },
    music: real.music ?? null,
    ...(real.photoCamera ? { photoCamera: real.photoCamera } : {}),
    events,
    tracks,
    difficulties: [
      { id: 'calm', name: 'Calm', summary: 'They leave you room.', rewinds: null },
      { id: 'fast', name: 'Fast', summary: 'They leave you little room.', rewinds: 3 },
      { id: 'ruthless', name: 'Ruthless', summary: 'They leave you none.', rewinds: 0 },
    ],
    get session() {
      if (!real.session || !sim) return real.session;
      return { ...race(real.session, sim), grid: gridUp ? { event: events[0]!, entrants } : null };
    },
    get results() {
      return real.results && raceResults(real.results);
    },
    get garage() {
      return {
        ...real.garage,
        credits: 12_450,
        rating: 372,
        stats: base,
        upgrades,
        tuning,
        cars: [
          ...real.garage.cars.map((c) => ({ ...c, rating: 372, strength: 'Fast bends' })),
          { model: 'rally' as const, name: 'Rally saloon', summary: 'Light and nervous.', strength: 'Best on snow', stats: base, rating: 388, price: 9800 },
          { model: 'muscle' as const, name: 'Muscle coupe', summary: 'Heavy, loud and very fast in a straight line.', strength: 'Straight lines', stats: base, rating: 410, price: 14500 },
        ],
      };
    },
  };
}
