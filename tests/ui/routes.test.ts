import { expect, test } from 'vitest';
import { MAP_OFFERS } from '../../src/core/maps';
import type { EventInfo, ModeInfo, UiView } from '../../src/core/ui';
import { firstRace, mapsOf, offersOn, pick, routesOf } from '../../src/ui/routes';

const mode = (id: string): ModeInfo => ({ id, name: id, summary: '', best: null });
const view = (events?: readonly EventInfo[]): UiView => ({
  modes: [mode('free'), mode('race')], events, session: null, results: null,
  garage: {} as UiView['garage'],
});

test('maps that are not shipped, or have no route yet, stay hidden', () => {
  expect(mapsOf(view()).every((m) => m.shipped)).toBe(true);
  const all = MAP_OFFERS.map((m) => ({ ...m, shipped: true, routes: m.id === 'city' ? m.routes : [['nowhere', ''] as const] }));
  expect(mapsOf(view(), all).map((m) => m.id)).toEqual(['city']);
});

test('every route of a shipped map exists and has an outline', () => {
  for (const map of MAP_OFFERS.filter((m) => m.shipped)) {
    const routes = routesOf(map, view());
    expect(routes.map((r) => r.id)).toEqual(map.routes.map(([id]) => id));
    expect(routes.every((r) => r.metres > 0 && r.shape.points.length > 100)).toBe(true);
  }
});

test('events come first, and modes fill in what they do not cover', () => {
  const track = routesOf(MAP_OFFERS[0]!, view())[0]!;
  const event = { id: 'opener', name: 'Opening night', modeId: 'race', trackId: track.id } as EventInfo;
  const elsewhere = { ...event, id: 'other', trackId: 'other' };
  const offers = offersOn(track, view([event, elsewhere]));
  expect(offers.map((o) => o.event?.id ?? o.mode?.id)).toEqual(['opener', 'free']);
});

test('a new player is led to the first open race with opponents, and nobody else is', () => {
  const event = (id: string, more: Partial<EventInfo>) => ({ id, name: id, modeId: 'race', trackId: 'copperyard', opponents: 5, locked: null, ...more }) as EventInfo;
  const events = [event('closed', { locked: 'Needs 100 reputation.' }), event('trial', { opponents: 0 }), event('opener', {})];
  const first = firstRace({ ...view(events), reputation: 0 });
  expect([first?.map.id, first?.offer.event?.id, first?.offer.track.id]).toEqual(['city', 'opener', 'copperyard']);
  expect(firstRace({ ...view(events), reputation: 12 })).toBe(null);
  expect(firstRace(view(events))).toBe(null);
});

test('a condition is kept where the map offers it, and is the standard one elsewhere', () => {
  const city = [{ id: 'rain', name: 'Rain' }, { id: 'clear', name: 'Clear' }];
  expect(pick(city, 'clear', 'rain')).toBe('clear');
  expect(pick(city, 'cloudyNight', null)).toBe('rain');
  expect(pick([], 'clear')).toBe(null);
});
