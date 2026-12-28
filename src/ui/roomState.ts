/** What the online screens show, worked out from the room alone: no page, so that it can be tested without one. */
import { MAP_OFFERS } from '../core/maps';
import {
  CIRCUITS, CODE_LENGTH, CODE_LETTERS, SITE, UNREACHABLE,
  type OnlineView, type PlayerView, type Problem, type RaceSettings, type Result, type RoomView,
} from '../core/online';
import { TRACKS } from '../core/tracks';
import { delta, lapTime, ordinal } from './format';

export type RoomPlace = 'connecting' | 'lobby' | 'race' | 'results' | 'message';

/** Where the player is as far as rooms go, or null outside: the single player menus are for null alone. */
export function roomPlace(view: OnlineView): RoomPlace | null {
  if (view.problem) return 'message';
  const { phase } = view;
  if (phase === 'off') return null;
  if (phase === 'joining') return 'connecting';
  return phase === 'countdown' || phase === 'racing' ? 'race' : phase;
}

// Written out, as baseScreen() is asked in every frame.
const SCREENS = { connecting: 'room-connecting', lobby: 'room-lobby', results: 'room-results', message: 'room-message' } as const;

/**
 * The menu at the bottom: that of the room if there is one, and otherwise `single`. A race has none, so that the
 * road is seen; its menu is opened on top.
 */
export function baseScreen<T extends string>(view: OnlineView | null, single: T | null): T | (typeof SCREENS)[keyof typeof SCREENS] | null {
  const place = view && roomPlace(view);
  if (!place) return single;
  return place === 'race' ? null : SCREENS[place];
}

/** A way on from a message. `again` is what was tried, once more. */
export type Way = 'again' | 'code' | 'create' | 'reload' | 'title';

export interface Notice {
  readonly title: string;
  readonly text: string;
  readonly ways: readonly Way[];
}

const NOTICES: Readonly<Record<Problem, Notice>> = {
  full: { title: 'That room is full', text: 'Every place in it is taken. Ask the host to allow more players, or wait until somebody leaves.', ways: ['again', 'create', 'title'] },
  'no-room': { title: 'No room with that code', text: 'Check the six characters, or ask for a new link. A room closes a little while after everybody has left it.', ways: ['code', 'create', 'title'] },
  taken: { title: 'The room could not be opened', text: 'Please try once more.', ways: ['create', 'title'] },
  started: { title: 'The race has already started', text: 'You can join when it is over and they are back in the lobby.', ways: ['again', 'title'] },
  token: { title: 'Your place is gone', text: 'You were away too long, and the room has let your seat go.', ways: ['again', 'title'] },
  replaced: { title: 'Playing somewhere else', text: 'Another window or tab has taken your place in the room.', ways: ['title'] },
  version: { title: 'Different versions of the game', text: 'Your game and the room do not match. Reload the page, then join again. A downloaded copy has to be replaced with a current one.', ways: ['reload', 'title'] },
  'bad-message': { title: 'The room did not understand your game', text: 'Reload the page, then join again.', ways: ['reload', 'title'] },
  rate: { title: 'Too many changes at once', text: 'Wait a minute, then join again.', ways: ['again', 'title'] },
  limit: { title: 'No more online races today', text: "Today's free allowance for online races is used up. It starts again at 00:00 UTC. Single player is not affected.", ways: ['title'] },
  idle: { title: 'The room was closed', text: 'Nothing happened in it for ten minutes.', ways: ['create', 'code', 'title'] },
  closed: { title: 'The room was closed', text: 'It had been empty, or open for two hours.', ways: ['create', 'code', 'title'] },
  lost: { title: 'Connection lost', text: 'The line to the room could not be got back. Single player is not affected.', ways: ['again', 'title'] },
  unreachable: { title: 'No way to the race server', text: `${UNREACHABLE} Single player is not affected.`, ways: ['again', 'title'] },
  world: { title: 'The circuit could not be loaded', text: 'Reload the page, then join again.', ways: ['reload', 'title'] },
};

export const noticeOf = (problem: Problem): Notice => NOTICES[problem];

export const WAY_LABELS: Readonly<Record<Way, string>> = {
  again: 'Try again', code: 'Enter a code', create: 'Create a room', reload: 'Reload the page', title: 'Title screen',
};

/** What the lobby is waiting for, in one line. */
export function lobbyStatus({ players }: RoomView, slot: number | null): string {
  if (players.length < 2) return 'Waiting for one more player. Send them the link or the code.';
  const away = players.filter((p) => !p.online);
  if (away.length > 0) return `${away[0]!.name} has lost the connection. Waiting a moment.`;
  const waiting = players.filter((p) => !p.ready);
  if (waiting.length === 0) return 'Everybody is ready.';
  if (waiting.some((p) => p.slot === slot)) return waiting.length === 1 ? 'Everybody is waiting for you.' : 'Press Ready when you are.';
  return waiting.length === 1 ? `Waiting for ${waiting[0]!.name} to press Ready.` : `Waiting for ${waiting.length} players to press Ready.`;
}

/**
 * What Apply sends, or null while nothing would arrive. More may have joined since the places were chosen, and the
 * room ignores settings without one for each of them.
 */
export function toApply(draft: RaceSettings, { room, reconnecting }: OnlineView): RaceSettings | null {
  if (reconnecting) return null;
  return { ...draft, max: Math.max(draft.max, room?.players.length ?? 0) };
}

export const playerState = (player: PlayerView): 'Ready' | 'Not ready' | 'Away' => (!player.online ? 'Away' : player.ready ? 'Ready' : 'Not ready');

/* What a room can race on: the closed circuits, all of them in the city. */
const CITY = MAP_OFFERS.find((m) => m.id === TRACKS[CIRCUITS[0]!]!.map)!;
export const CIRCUIT_NAMES = CIRCUITS.map((id) => [id, TRACKS[id]!.name] as const);
export const WEATHERS = CITY.conditions.map((c) => [c.id, c.name] as const);
export const TIMES = CITY.times!.map((c) => [c.id, c.name] as const);

export const defaultSettings = (): RaceSettings => ({ track: CIRCUITS[0]!, laps: 3, weather: WEATHERS[0]![0], time: TIMES[0]![0], max: 8 });

const nameIn = (list: readonly (readonly [string, string])[], id: string) => list.find(([key]) => key === id)?.[1] ?? id;

/** The race as it is set, a name and a value per line. */
export const raceFacts = ({ track, laps, weather, time, max }: RaceSettings): readonly (readonly [string, string])[] => [
  ['Circuit', nameIn(CIRCUIT_NAMES, track)],
  ['Laps', String(laps)],
  ['Weather', nameIn(WEATHERS, weather)],
  ['Time of day', nameIn(TIMES, time)],
  ['Room for', `${max} players`],
];

/**
 * A player's own line of the results. The slot alone does not say: whoever joins during the results may get the one
 * that somebody who left had.
 */
type Self = Pick<PlayerView, 'slot' | 'name'> | null;

const isOwn = (result: Result, self: Self) => result.slot === self?.slot && result.name === self.name;

export interface Standing {
  readonly place: string;
  readonly name: string;
  readonly car: string;
  readonly time: string;
  readonly you: boolean;
}

/** The winner's time, then the distance behind the winner. */
export function standings(results: readonly Result[], self: Self, car: (result: Result) => string): Standing[] {
  const first = results[0]?.time ?? null;
  return results.map((r) => ({
    place: r.place === null ? '–' : String(r.place),
    name: r.name,
    car: car(r),
    time:
      r.status === 'unclassified' ? 'Not classified'
      : r.status === 'dnf' || r.time === null ? 'Did not finish'
      : r.place === 1 || first === null ? lapTime(r.time / 1000)
      : delta((r.time - first) / 1000),
    you: isOwn(r, self),
  }));
}

export function headline(results: readonly Result[], self: Self): string {
  const own = results.find((r) => isOwn(r, self));
  if (!own) return 'Race over';
  if (own.status === 'unclassified' || own.place === null) return 'Not classified';
  if (own.status === 'dnf') return 'Not finished';
  return own.place === 1 ? 'You win' : `${ordinal(own.place)} of ${results.length}`;
}

/** What was typed or pasted, down to the letters that a code can have. A whole link gives its code. */
export function codeFrom(text: string): string {
  const linked = /[?&]room=([^&#\s]*)/i.exec(text)?.[1] ?? text;
  return [...linked.toUpperCase()].filter((c) => CODE_LETTERS.includes(c)).slice(0, CODE_LENGTH).join('');
}

/** A name for somebody who does not want to type one. */
export const defaultName = (random: number): string => `Driver ${100 + (random % 900)}`;

/**
 * The link that brings another player into the room. A finished copy running on the player's own computer is of no
 * use to anybody else, so its link is to the game on the web.
 */
export function inviteLink(code: string, at: { readonly origin: string; readonly hostname: string; readonly pathname: string }, finished: boolean): string {
  const local = at.hostname === '127.0.0.1' || at.hostname === 'localhost';
  return `${finished && local ? `${SITE}/` : at.origin + at.pathname}?room=${code}`;
}
