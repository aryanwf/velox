import type { MapId } from './track';

/** Weather and light of a map, read from `?weather=` while it loads. With MapOffer.times it is the weather alone, and the light comes from `?time=`. */
export interface Condition {
  readonly id: string;
  readonly name: string;
}

/** What the menus say about a map, and what a player may choose there. The routes themselves are in tracks.ts. */
export interface MapOffer {
  readonly id: MapId;
  readonly name: string;
  readonly summary: string;
  /** False keeps the map and its routes out of the game. The map's team flips it in the PR that makes the map ready. */
  readonly shipped: boolean;
  /** Route id and one sentence on how it drives, in the order shown. Only routes listed here are offered. */
  readonly routes: readonly (readonly [trackId: string, summary: string])[];
  /** Conditions the map can really show, the standard one first. With fewer than two the menu does not ask. */
  readonly conditions: readonly Condition[];
  /** Times of day that go with every one of the conditions, the standard one first. Left out when the conditions name the light as well. */
  readonly times?: readonly Condition[];
}

export const MAP_OFFERS: readonly MapOffer[] = [
  {
    id: 'city',
    name: 'Neon city',
    summary: 'Shop windows, traffic and streets that are seldom dry.',
    shipped: true,
    routes: [
      ['boulevard', 'Wide bends through downtown, the tunnels and the elevated road.'],
      ['lantern-mile', 'Medium bends that run into each other, and one hard stop.'],
      ['copperyard', 'Street corners and a chicane between warehouses, with hardly a straight.'],
      ['ringway', 'Long fast bends on the elevated road, and back through the tunnel.'],
    ],
    // The names in settings.ts. Render can show every pair.
    conditions: [{ id: 'rain', name: 'Rain' }, { id: 'drizzle', name: 'Drizzle' }, { id: 'storm', name: 'Storm' }, { id: 'clear', name: 'Clear' }],
    times: [{ id: 'night', name: 'Night' }, { id: 'dawn', name: 'Dawn' }, { id: 'day', name: 'Day' }, { id: 'dusk', name: 'Dusk' }],
  },
  {
    id: 'snow',
    name: 'Snow rally',
    summary: 'Packed snow, ice and trees that do not move.',
    shipped: true,
    routes: [['whitepine', 'Down through the forest, across the frozen lake and up the other side.']],
    conditions: [{ id: 'evening', name: 'Evening sun' }, { id: 'night', name: 'Clear night' }, { id: 'snowfall', name: 'Snowfall' }],
  },
  {
    id: 'highway',
    name: 'Winter highway',
    summary: 'Many lanes, long bends and room for top speed.',
    shipped: true,
    routes: [['varnmoor', 'Over the moor on four lanes, with bridges, junctions and room for top speed.']],
    // The names in src/world/highway/light.ts.
    conditions: [
      { id: 'cloudyNight', name: 'Night, light snow' },
      { id: 'clearNight', name: 'Clear night' },
      { id: 'dusk', name: 'Dusk' },
      { id: 'day', name: 'Day' },
    ],
  },
];
