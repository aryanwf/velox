import type { TimeOfDay, Weather } from './settings';
import type { MapId } from './track';

/** What the menus say about a map, and what a player may choose there. The routes themselves are in tracks.ts. */
export interface MapOffer {
  readonly id: MapId;
  readonly name: string;
  readonly summary: string;
  /** False keeps the map and its routes out of the game. The map's team flips it in the PR that makes the map ready. */
  readonly shipped: boolean;
  /** Route id and one sentence on how it drives, in the order shown. Only routes listed here are offered. */
  readonly routes: readonly (readonly [trackId: string, summary: string])[];
  /** Conditions the map can really show. With fewer than two there is nothing to choose, and the menu leaves it out. */
  readonly weathers: readonly Weather[];
  readonly times: readonly TimeOfDay[];
}

export const MAP_OFFERS: readonly MapOffer[] = [
  {
    id: 'city',
    name: 'Night city',
    summary: 'Wet asphalt, shop windows and traffic in the rain.',
    shipped: true,
    routes: [
      ['boulevard', 'Wide bends through downtown, the tunnels and the elevated road.'],
      ['lantern-mile', 'Medium bends that run into each other, and one hard stop.'],
      ['copperyard', 'Street corners and a chicane between warehouses, with hardly a straight.'],
      ['ringway', 'Long fast bends on the elevated road, and back through the tunnel.'],
    ],
    weathers: ['rain', 'clear', 'drizzle', 'storm'],
    times: ['night', 'dawn', 'day', 'dusk'],
  },
  {
    id: 'snow',
    name: 'Snow rally',
    summary: 'Packed snow, ice and trees that do not move.',
    shipped: false,
    routes: [['whitepine', 'Down through the forest, across the frozen lake and up the other side.']],
    weathers: [],
    times: [],
  },
  {
    id: 'highway',
    name: 'Winter highway',
    summary: 'Many lanes, long bends and high speed under heavy clouds.',
    shipped: true,
    routes: [['varnmoor', 'Over the moor on four lanes, with bridges, junctions and room for top speed.']],
    weathers: [],
    times: [],
  },
];
