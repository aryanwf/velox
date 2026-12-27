import type { Preferences } from '../core/preferences';
import type { UiActions, UiView } from '../core/ui';
import { Flag, h } from './dom';
import './nowPlaying.css';

/** Sent on the document when the key has skipped a track. */
export const TRACK_SKIPPED = 'track-skipped';

/** Seconds the name stays up. */
const SHOWN = 4;

type KeyPress = Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'>;

export const skipsTrack = (press: KeyPress, keys: readonly string[]): boolean =>
  !press.repeat && !press.ctrlKey && !press.metaKey && !press.altKey && keys.includes(press.code);

/**
 * When the name of the track is up: for a moment when one starts in a race, and after a skip anywhere.
 * `now` in seconds.
 */
export class Announcement {
  /** The track last seen in this race. */
  private heard: string | null = null;
  private until = 0;
  private asked = false;

  skipped(): void {
    this.asked = true;
  }

  shows(now: number, music: UiView['music'], racing: boolean, title: boolean): boolean {
    if (title) this.heard = null;
    if (!music?.on) {
      this.asked = false;
      return false;
    }
    if (this.asked || (racing && music.track !== this.heard)) this.until = now + SHOWN;
    if (racing) this.heard = music.track;
    this.asked = false;
    return now < this.until;
  }
}

export interface NowPlaying {
  /** Every frame, with whether a menu is up. */
  update(now: number, menu: boolean): void;
}

/** The name of the music, low on the right, and the key that skips to the next track. */
export function createNowPlaying(root: HTMLElement, preferences: Preferences, view: UiView, actions: UiActions): NowPlaying {
  const name = document.createTextNode('');
  const el = h('div', { class: 'now-playing', 'data-off': '', 'aria-live': 'polite' }, h('small', {}, 'Music'), name);
  root.append(el);
  const off = new Flag(el, 'data-off');
  const inMenu = new Flag(el, 'data-menu');
  const announcement = new Announcement();

  // Not in the capture phase: a key that is being bound in the settings never gets here.
  window.addEventListener('keydown', (e) => {
    const target = e.target as Element | null;
    if (!actions.nextTrack || target?.closest?.('input, select, textarea') || !skipsTrack(e, preferences.keys.nextTrack)) return;
    // Enter and Space still press a focused button.
    if (!target?.closest?.('button')) e.preventDefault();
    actions.nextTrack();
    announcement.skipped();
    document.dispatchEvent(new Event(TRACK_SKIPPED));
  });

  return {
    update(now, menu) {
      const { music, session, results } = view;
      const racing = !menu && session !== null;
      // Nothing over a picture that is being composed or watched.
      const shown = announcement.shows(now, music, racing, session === null && results === null) && !view.photo && !view.replay;
      if (shown && name.data !== music!.track) name.data = music!.track;
      off.set(!shown);
      inMenu.set(menu);
    },
  };
}
