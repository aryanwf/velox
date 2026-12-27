/** The music of the game as far as menus and preferences need to know it. The notes are in src/game/audio/tracks/. */

/** In the order in which the settings list them and a skip steps through them. */
export const MUSIC_TRACKS = [
  { id: 'warm-bay', name: 'Warm Bay' },
  { id: 'sodium-rain', name: 'Sodium Rain' },
  { id: 'fourth-lane', name: 'Fourth Lane' },
  { id: 'hoarfrost', name: 'Hoarfrost' },
  { id: 'searchlight', name: 'Searchlight' },
] as const;
export type MusicTrackId = (typeof MUSIC_TRACKS)[number]['id'];

/** `drive` picks the track that fits what is going on. */
export const MUSIC_CHOICES = ['drive', 'shuffle', ...MUSIC_TRACKS.map((t) => t.id)] as const;
export type MusicChoice = 'drive' | 'shuffle' | MusicTrackId;

export const musicName = (id: MusicTrackId): string => MUSIC_TRACKS.find((t) => t.id === id)!.name;
