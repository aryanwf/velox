import { MAP_OFFERS, type Condition, type MapOffer } from '../core/maps';
import { DEFAULT_TRACK, loadTrack, TRACKS } from '../core/tracks';
import type { EventInfo, ModeInfo, TrackInfo, UiView } from '../core/ui';

/** One thing to do on a route: an event made by Gameplay, or a mode that runs anywhere. */
export interface Offer {
  readonly event: EventInfo | null;
  readonly mode: ModeInfo | null;
  readonly track: TrackInfo;
}

/** What the player is putting together between the title and the start. */
export interface Plan {
  map: MapOffer | null;
  offer: Offer | null;
  difficultyId: string | null;
  condition: string | null;
  time: string | null;
}

const OUTLINE_POINTS = 160;
const known = new Map<string, TrackInfo>();

/** Length, corners and outline of a route, measured on the route itself. */
function describe(id: string, map: MapOffer, summary: string): TrackInfo {
  let info = known.get(id);
  if (!info) {
    const track = loadTrack(id);
    const steps = track.closed ? OUTLINE_POINTS : OUTLINE_POINTS - 1;
    const points = Array.from({ length: OUTLINE_POINTS }, (_, i) => {
      const { x, z } = track.sample((i / steps) * track.length);
      return [x, z] as const;
    });
    info = {
      id, summary, name: track.name, map: map.id, metres: track.length, corners: track.corners.length,
      shape: { points, closed: track.closed },
    };
    known.set(id, info);
  }
  return info;
}

/** The route this page was loaded with. main.ts reads the same address. */
export function currentTrackId(): string {
  const asked = new URLSearchParams(location.search).get('track') ?? '';
  return Object.hasOwn(TRACKS, asked) ? asked : DEFAULT_TRACK;
}

/** The map this page was loaded with, and the conditions it was loaded in: null when it offers none. */
export function currentMap(): MapOffer | null {
  const id = TRACKS[currentTrackId()]!.map;
  return offered.find((m) => m.id === id) ?? null;
}

const loadedWith = (key: 'weather' | 'time', offers: readonly Condition[] = []): string | null => {
  const asked = new URLSearchParams(location.search).get(key);
  return (offers.find((c) => c.id === asked) ?? offers[0])?.id ?? null;
};
export const currentCondition = () => loadedWith('weather', currentMap()?.conditions);
export const currentTime = () => loadedWith('time', currentMap()?.times);

/** The first of the wanted ids that is on offer, or else the standard one. */
export const pick = (offers: readonly Condition[], ...wanted: (string | null)[]): string | null =>
  wanted.find((id) => offers.some((c) => c.id === id)) ?? offers[0]?.id ?? null;

/** Routes of a map that exist. Gameplay may describe them itself; otherwise the track says it all. */
export function routesOf(map: MapOffer, view: UiView): readonly TrackInfo[] {
  if (view.tracks) return view.tracks.filter((t) => (t.map ?? 'city') === map.id);
  return map.routes.filter(([id]) => Object.hasOwn(TRACKS, id)).map(([id, summary]) => describe(id, map, summary));
}

/** For ?mock=1, which shows the maps that are still being built as well. */
let offered = MAP_OFFERS;
export function offerEveryMap(): void {
  offered = MAP_OFFERS.map((m) => ({ ...m, shipped: true, conditions: m.conditions.length > 0 ? m.conditions : [{ id: 'one', name: 'Rain' }, { id: 'two', name: 'Dawn' }] }));
}

/** Maps that are ready and have at least one route. */
export const mapsOf = (view: UiView, offers: readonly MapOffer[] = offered): readonly MapOffer[] =>
  offers.filter((m) => m.shipped && routesOf(m, view).length > 0);

/** A race to begin with, for a player who has not earned anything yet: the first one that is open. Null for everybody else. */
export function firstRace(view: UiView): { readonly map: MapOffer; readonly offer: Offer } | null {
  if (view.reputation !== 0) return null;
  const event = view.events?.find((e) => e.locked === null && e.opponents > 0);
  for (const map of event ? mapsOf(view) : []) {
    const track = routesOf(map, view).find((t) => t.id === event!.trackId);
    if (track) return { map, offer: { event: event!, mode: view.modes.find((m) => m.id === event!.modeId) ?? null, track } };
  }
  return null;
}

/** What can be done on a route: its events, then every mode that no event covers there. */
export function offersOn(track: TrackInfo, view: UiView): readonly Offer[] {
  const events = (view.events ?? []).filter((e) => e.trackId === track.id);
  const covered = new Set(events.map((e) => e.modeId));
  return [
    ...events.map((event) => ({ event, mode: view.modes.find((m) => m.id === event.modeId) ?? null, track })),
    ...view.modes.filter((m) => !covered.has(m.id)).map((mode) => ({ event: null, mode, track })),
  ];
}
