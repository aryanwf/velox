import { loadTrack, TRACKS } from '../core/tracks';
import type { Difficulty, TrackInfo } from '../core/ui';
import { freeRun } from './modes/freeRun';
import { race } from './modes/race';
import type { Rules } from './modes/rules';

export interface EventDef {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly modeId: string;
  readonly trackId: string;
  readonly laps: number | null;
  readonly opponents: number;
  readonly rules: () => Rules;
}

/** Modes that can be started without an event. */
export const MODES = [
  { id: 'free', name: 'Free run', summary: 'No finish line. Near misses build a combo.', rules: freeRun },
] as const;

const ALL: readonly EventDef[] = [
  {
    id: 'lantern-cup', name: 'Lantern Cup', summary: 'Three laps of flowing bends and one hard stop, on closed roads.',
    modeId: 'race', trackId: 'lantern-mile', laps: 3, opponents: 5, rules: () => race({ laps: 3, opponents: 5, traffic: 0 }),
  },
  {
    id: 'copperyard-dash', name: 'Copperyard Dash', summary: 'Four laps between warehouses. Hardly a straight to pass on.',
    modeId: 'race', trackId: 'copperyard', laps: 4, opponents: 5, rules: () => race({ laps: 4, opponents: 5, traffic: 0 }),
  },
  {
    id: 'ringway-grand', name: 'Ringway Grand', summary: 'Two long laps over the elevated road and through the tunnel, flat out for most of it.',
    modeId: 'race', trackId: 'ringway', laps: 2, opponents: 5, rules: () => race({ laps: 2, opponents: 5, traffic: 0 }),
  },
  {
    id: 'boulevard-sprint', name: 'Boulevard Sprint', summary: 'Five kilometres through evening traffic, first to the line.',
    modeId: 'race', trackId: 'boulevard', laps: null, opponents: 5, rules: () => race({ metres: 5000, opponents: 5, traffic: 10 }),
  },
  {
    id: 'whitepine-rally', name: 'Whitepine rally', summary: 'Four cars, one narrow road of packed snow and ice. Start last, finish first.',
    modeId: 'race', trackId: 'whitepine', laps: null, opponents: 3, rules: () => race({ metres: Infinity, opponents: 3, traffic: 0 }),
  },
  {
    id: 'varnmoor-sprint', name: 'Ring road sprint', summary: 'Ten kilometres of motorway in the rush hour, as fast as the car goes.',
    modeId: 'race', trackId: 'varnmoor', laps: null, opponents: 5, rules: () => race({ metres: 10_000, opponents: 5, traffic: 26 }),
  },
];

/** Events on the tracks that exist. The snow map is not built yet: until then its track runs through the city, so it stays out of the menus. */
export const EVENTS = ALL.filter((e) => TRACKS[e.trackId] && TRACKS[e.trackId]!.map !== 'snow');

export const DIFFICULTIES: readonly (Difficulty & { readonly level: number })[] = [
  { id: 'relaxed', name: 'Relaxed', summary: 'Opponents brake early and make mistakes.', level: 0.15 },
  { id: 'steady', name: 'Steady', summary: 'A fair fight for a clean lap.', level: 0.5 },
  { id: 'sharp', name: 'Sharp', summary: 'They use most of the grip and leave little room.', level: 0.8 },
  { id: 'works', name: 'Works drivers', summary: 'Close to the limit, lap after lap.', level: 1 },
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
