import { loadTrack, TRACKS } from '../core/tracks';
import type { Difficulty, TrackInfo } from '../core/ui';
import type { Fitted } from './career/upgrades';
import { drift } from './modes/drift';
import { freeRun } from './modes/freeRun';
import { race, type RaceFormat } from './modes/race';
import { pursuit } from './modes/pursuit';
import type { Rules } from './modes/rules';
import { scoreAttack } from './modes/scoreAttack';
import { speedTrap } from './modes/speedTrap';
import { timeTrial, type GhostStore } from './modes/timeTrial';

/** Highest ratings for the events of each step: a little above what the opponents have. */
const LIMIT_STOCK = 540;
const LIMIT_CLUB = 600;
/** Whoever could enter with a tuned car before has to stay welcome. */
const LIMIT_SPORT = 680;

export interface EventDef {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly modeId: string;
  readonly trackId: string;
  readonly laps: number | null;
  readonly opponents: number;
  readonly rules: (ghosts: GhostStore) => Rules;
  /** Credits for the first place, or for reaching `par`. */
  readonly reward: number;
  /** About how long it takes, for the pay. Measured with an average driver. */
  readonly minutes: number;
  /** Needed to enter. */
  readonly reputation: number;
  /** Highest rating allowed. */
  readonly limit?: number;
  /** A good result in modes without places, and whether less is better. */
  readonly par?: number;
  readonly parLower?: boolean;
}

/** Credits per minute for the first place, by step of the career. Close together, so that no event is the one to repeat. */
const PAY = [825, 975, 1125, 1250] as const;
const pay = (minutes: number, step: 0 | 1 | 2 | 3) => ({ minutes, reward: Math.round((minutes * PAY[step]) / 10) * 10 });

/** Modes that can be started without an event. */
export const MODES = [
  { id: 'free', name: 'Free run', summary: 'No finish line. Near misses build a combo.', rules: freeRun },
] as const;

/** What opponents have fitted, by step of the career. */
const CLUB: Fitted = { engine: 'street', tyres: 'wide', weight: 'light' };
const WORKS: Fitted = { engine: 'race', gearbox: 'race', differential: 'sport', tyres: 'wide', brakes: 'race', suspension: 'race', weight: 'lighter', aero: 'race' };
/** For the finals on Ringway: with race engines on its long straights nobody could catch them with the kits a player has by then. */
const NIGHT: Fitted = { ...WORKS, engine: 'sport', weight: 'light', aero: 'street' };
/** Open class: everything fitted to the other cars, against hypercars as they are sold. */
const OPEN = { kit: { ...WORKS, weight: 'race' }, kits: { hyper: {} } } satisfies Partial<RaceFormat>;

/** The same on every circuit; `par` is a good lap in the stock car. */
const trial = (trackId: string, name: string, par: number, minutes: number): EventDef => ({
  id: `${trackId}-trial`, name, summary: 'Three flying laps alone, against the ghost of your best one.',
  modeId: 'trial', trackId, laps: 3, opponents: 0, rules: timeTrial, ...pay(minutes, 0), reputation: 0, par, parLower: true,
});

/** `par` is a little under what a simulated driver reaches that slides the bends with the standard driving aids. */
const slide = (id: string, trackId: string, name: string, summary: string, laps: number | null, par: number, minutes: number): EventDef => ({
  id, name, summary, modeId: 'drift', trackId, laps, opponents: 0, ...pay(minutes, 0), reputation: 0, par,
  rules: () => drift(laps === null ? {} : { laps }),
});

const ALL: readonly EventDef[] = [
  {
    id: 'lantern-cup', name: 'Market Cup', summary: 'Three laps of flowing bends and one hard stop, on closed roads.',
    modeId: 'race', trackId: 'lantern-mile', laps: 3, opponents: 5, ...pay(3.6, 0), reputation: 0, limit: LIMIT_STOCK,
    rules: () => race({ laps: 3, opponents: 5, traffic: 0 }),
  },
  {
    id: 'lantern-masters', name: 'Market Trophy', summary: 'Five laps against works cars.',
    modeId: 'race', trackId: 'lantern-mile', laps: 5, opponents: 7, ...pay(5.8, 3), reputation: 280,
    rules: () => race({ laps: 5, opponents: 7, traffic: 0, kit: WORKS }),
  },
  trial('lantern-mile', 'Market Loop time trial', 68, 3.4),
  {
    id: 'copperyard-dash', name: 'Copperyard Dash', summary: 'Four laps between warehouses. Hardly a straight to pass on.',
    modeId: 'race', trackId: 'copperyard', laps: 4, opponents: 5, ...pay(5.8, 0), reputation: 0, limit: LIMIT_STOCK,
    rules: () => race({ laps: 4, opponents: 5, traffic: 0 }),
  },
  trial('copperyard', 'Copperyard time trial', 62, 3.2),
  slide('copperyard-drift', 'copperyard', 'Copperyard drift', 'Two laps of street corners for points. Pull the handbrake into a bend to slide; walls pay more, touching them loses the combo.', 2, 4000, 2.4),
  slide('lantern-mile-drift', 'lantern-mile', 'Market Loop drift', 'Two laps of long bends for points: angle, speed and closeness to the walls. Link slides to multiply them.', 2, 12000, 2.5),
  slide('whitepine-drift', 'whitepine', 'Frozen Lake drift', 'The whole snow road for points. It slides easily, so keep it out of the banks.', null, 6000, 2.8),
  {
    id: 'ringway-grand', name: 'Ringway Grand', summary: 'Two long laps over the elevated road and through the tunnel, flat out for most of it.',
    modeId: 'race', trackId: 'ringway', laps: 2, opponents: 5, ...pay(4.3, 1), reputation: 100, limit: LIMIT_CLUB,
    rules: () => race({ laps: 2, opponents: 5, traffic: 0, kit: CLUB }),
  },
  {
    id: 'ringway-finals', name: 'Ringway Night Finals', summary: 'Four laps, the fastest field in the city.',
    modeId: 'race', trackId: 'ringway', laps: 4, opponents: 7, ...pay(8.3, 3), reputation: 400,
    rules: () => race({ laps: 4, opponents: 7, traffic: 0, kit: NIGHT }),
  },
  trial('ringway', 'Ringway time trial', 126, 6.2),
  {
    id: 'boulevard-sprint', name: 'Boulevard Sprint', summary: 'Five kilometres through evening traffic, first to the line.',
    modeId: 'race', trackId: 'boulevard', laps: null, opponents: 5, ...pay(2.3, 0), reputation: 0, limit: LIMIT_CLUB,
    rules: () => race({ metres: 5000, opponents: 5, traffic: 10 }),
  },
  {
    id: 'boulevard-weave', name: 'Rush hour weave', summary: 'Ninety seconds in traffic. Near misses score, and buy a little time.',
    modeId: 'score', trackId: 'boulevard', laps: null, opponents: 0, ...pay(1.6, 0), reputation: 0, par: 5000, rules: scoreAttack,
  },
  {
    id: 'boulevard-pursuit', name: 'Boulevard pursuit', summary: 'Shake off the police. The longer it takes, the more come, and the more it is worth.',
    modeId: 'pursuit', trackId: 'boulevard', laps: null, opponents: 0, ...pay(2, 0), reputation: 0, par: 6000, rules: pursuit,
  },
  {
    id: 'whitepine-rally', name: 'Frozen Lake rally', summary: 'Four cars, one narrow road of packed snow and ice.',
    modeId: 'race', trackId: 'whitepine', laps: null, opponents: 3, ...pay(2.9, 1), reputation: 60, limit: LIMIT_CLUB,
    rules: () => race({ metres: Infinity, opponents: 3, traffic: 0, cars: ['hatch'], ease: -0.08 }),
  },
  {
    id: 'whitepine-stage', name: 'Frozen Lake solo', summary: 'The whole road alone, against the clock.',
    modeId: 'stage', trackId: 'whitepine', laps: null, opponents: 0, ...pay(2.7, 0), reputation: 0, par: 165, parLower: true,
    rules: () => race({ metres: Infinity, opponents: 0, traffic: 0 }),
  },
  {
    id: 'varnmoor-sprint', name: 'Ring road sprint', summary: 'Ten kilometres of motorway in the rush hour, as fast as the car goes.',
    modeId: 'race', trackId: 'varnmoor', laps: null, opponents: 5, ...pay(4, 2), reputation: 100, limit: LIMIT_SPORT,
    rules: () => race({ metres: 10_000, opponents: 5, traffic: 26 }),
  },
  {
    id: 'varnmoor-weave', name: 'Motorway weave', summary: 'Ninety seconds between lorries and commuters at full speed.',
    modeId: 'score', trackId: 'varnmoor', laps: null, opponents: 0, ...pay(1.6, 0), reputation: 0, par: 5500, rules: scoreAttack,
  },
  {
    id: 'varnmoor-trap', name: 'Speed cameras', summary: 'Five cameras on the ring road. Only your speed as you pass them counts.',
    modeId: 'trap', trackId: 'varnmoor', laps: null, opponents: 0, ...pay(3.4, 0), reputation: 0, par: 65, rules: speedTrap,
  },
  {
    id: 'varnmoor-pursuit', name: 'Motorway pursuit', summary: 'Four lanes, four patrol cars, no exits.',
    modeId: 'pursuit', trackId: 'varnmoor', laps: null, opponents: 0, ...pay(2.3, 2), reputation: 180, par: 8000, rules: pursuit,
  },
  {
    id: 'boulevard-open', name: 'Boulevard Open', summary: 'Open class: eight kilometres through evening traffic, against hypercars.',
    modeId: 'race', trackId: 'boulevard', laps: null, opponents: 5, ...pay(3.2, 3), reputation: 500,
    rules: () => race({ metres: 8000, opponents: 5, traffic: 10, ...OPEN, cars: ['hyper', 'hyper', 'gt', 'rally', 'h7'] }),
  },
  {
    id: 'varnmoor-open', name: 'Ring Road Open', summary: 'Open class: fifteen kilometres of motorway traffic, as fast as anything goes.',
    modeId: 'race', trackId: 'varnmoor', laps: null, opponents: 5, ...pay(5.4, 3), reputation: 600,
    rules: () => race({ metres: 15_000, opponents: 5, traffic: 26, ...OPEN, cars: ['hyper', 'hyper', 'gt', 'hyper', 'muscle'] }),
  },
  {
    id: 'ringway-open', name: 'Ringway Open Final', summary: 'Open class: three laps of Ringway against the fastest cars there are.',
    modeId: 'race', trackId: 'ringway', laps: 3, opponents: 7, ...pay(6.2, 3), reputation: 750,
    rules: () => race({ laps: 3, opponents: 7, traffic: 0, ...OPEN, ease: -0.03, cars: ['hyper', 'hyper', 'gt', 'hyper', 'h7', 'gt', 'rally'] }),
  },
];

/** Events on the tracks that exist. */
export const EVENTS = ALL.filter((e) => TRACKS[e.trackId]);

export const DIFFICULTIES: readonly (Difficulty & { readonly level: number; /** Per event; null is as many as wanted. */ readonly rewinds: number | null })[] = [
  { id: 'relaxed', name: 'Relaxed', summary: 'Opponents brake early and make mistakes. You start third.', level: 0.15, rewinds: null },
  { id: 'steady', name: 'Steady', summary: 'A fair fight for a clean lap. You start last.', level: 0.5, rewinds: 3 },
  { id: 'sharp', name: 'Sharp', summary: 'They use most of the grip and leave little room. You start third.', level: 0.8, rewinds: 1 },
  { id: 'works', name: 'Works drivers', summary: 'Close to the limit, lap after lap. You start third.', level: 1, rewinds: 0 },
];

const SUMMARIES: Readonly<Record<string, string>> = {
  boulevard: 'A long circuit of wide avenues. Hardly a reason to brake, except the traffic.',
  'lantern-mile': 'Medium bends that run into each other, and one hard stop.',
  copperyard: 'Street corners and a chicane between warehouses.',
  ringway: 'Long, fast bends on the elevated road and in the tunnel.',
  whitepine: 'Through the forest, down to the frozen lake and up the other side.',
  varnmoor: 'A motorway ring for top speed.',
};

/** Outlines for the menus. Working one out takes a moment, so each is made when first asked for. */
export const TRACK_INFOS: readonly TrackInfo[] = Object.values(TRACKS)
  .filter((def) => EVENTS.some((e) => e.trackId === def.id))
  .map((def) => {
    const get = () => loadTrack(def.id);
    return {
      id: def.id,
      name: def.name,
      summary: SUMMARIES[def.id] ?? '',
      map: def.map,
      get corners() {
        return get().corners.length;
      },
      get metres() {
        return get().length;
      },
      get shape() {
        const step = Math.max(16, get().length / 240);
        const count = Math.ceil(get().length / step);
        const points = Array.from({ length: count + (def.closed ? 0 : 1) }, (_, i) => {
          const { x, z } = get().sample(Math.min(get().length, i * step));
          return [x, z] as const;
        });
        Object.defineProperty(this, 'shape', { value: { points, closed: def.closed } });
        return { points, closed: def.closed };
      },
    };
  });
