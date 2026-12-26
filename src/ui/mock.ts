import type { SimState } from '../core/types';
import { SHIPPED, type Dashboard, type EventInfo, type MapMarker, type ResultsView, type SessionView, type TrackInfo, type UiActions, type UiView } from '../core/ui';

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
  track('harbour', 'Harbour loop', 4310, 'Two long straights and a slow chicane under the cranes.', (a) => 400 + 130 * Math.sin(3 * a) + 60 * Math.cos(2 * a)),
  track('arcade', 'Arcade mile', 1640, 'Tight and bumpy between the shopping streets.', (a) => 300 + 90 * Math.cos(4 * a) + 70 * Math.sin(a)),
  track('ring', 'Outer ring', 7820, 'Flat out, with one corner that matters.', (a) => 500 + 60 * Math.sin(2 * a + 1)),
];

const event = (id: string, name: string, summary: string, trackId: string, laps: number, ratingLimit: number, reward: number, locked: string | null = null): EventInfo => ({
  id, name, summary, modeId: 'race', trackId, laps, opponents: 7, ratingLimit, reward, locked,
  best: id === 'opener' ? { label: 'Best finish', value: 2, unit: 'place' } : null,
});
const events: EventInfo[] = [
  event('opener', 'Opening night', 'A short race to learn the circuit.', 'harbour', 3, 400, 4000),
  event('shops', 'Closing time', 'Narrow streets, wet stone, no room to pass.', 'arcade', 6, 550, 6500),
  event('ring', 'Ring sprint', 'The fastest road in the city.', 'ring', 4, 700, 9000),
  event('final', 'Works trophy', 'The best cars and the best drivers.', 'harbour', 10, 850, 25000, 'Win Ring sprint first.'),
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
  ['Ines Varga', 'Corsair GT', 398], ['Tomas Brandt', 'Halden R', 391], ['You', 'Seven', 372], ['Aiko Moreau', 'Halden R', 388],
  ['Sam Okafor', 'Meridian', 365], ['Lena Fischer', 'Corsair GT', 379], ['Nuno Reis', 'Meridian', 351], ['Petra Lind', 'Atlas 4', 340],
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
});

function raceResults(real: ResultsView): ResultsView {
  return {
    ...real,
    title: 'Opening night',
    place: { now: 3, of: 8 },
    headline: { label: 'Race time', value: 268.914, unit: 'seconds', record: true },
    standings: entrants.map((e, i) => ({ ...e, seconds: i === 7 ? null : 264.02 + i * 2.447, bestLap: 86.9 + i * 0.41 })),
    figures: real.figures.slice(2, 3),
    rewards: [
      { label: 'Third place', value: 2200, unit: 'credits' },
      { label: 'Assists and difficulty', value: 330, unit: 'credits' },
    ],
  };
}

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
    events,
    tracks,
    difficulties: [
      { id: 'calm', name: 'Calm', summary: '' },
      { id: 'fast', name: 'Fast', summary: '' },
      { id: 'ruthless', name: 'Ruthless', summary: '' },
    ],
    get session() {
      if (!real.session || !sim) return real.session;
      return { ...race(real.session, sim), grid: gridUp ? { event: events[0]!, entrants } : null };
    },
    get results() {
      return real.results && raceResults(real.results);
    },
    get garage() {
      return real.garage;
    },
  };
}
