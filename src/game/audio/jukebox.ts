import { MUSIC_TRACKS, type MusicChoice, type MusicTrackId } from '../../core/music';
import { Rng } from '../../core/rng';

const IDS = MUSIC_TRACKS.map((t) => t.id);
const after = (id: MusicTrackId): MusicTrackId => IDS[(IDS.indexOf(id) + 1) % IDS.length]!;

/**
 * Which track is on, by the player's choice. `fitting` is the track that suits what is going on.
 * It outlives the sound device, so that nothing is forgotten when that has to be opened again.
 */
export class Jukebox {
  private track: MusicTrackId | null = null;
  private choice: MusicChoice | null = null;
  /** What is still to come in the shuffled order. */
  private bag: MusicTrackId[] = [];
  /** The track skipped to while the choice is `drive`, until something else would fit. */
  private instead: { readonly track: MusicTrackId; readonly fitting: MusicTrackId } | null = null;
  private readonly rng: Rng;

  constructor(seed: number) {
    this.rng = new Rng(seed);
  }

  /** The track to play now. Call every frame. */
  play(choice: MusicChoice, fitting: MusicTrackId): MusicTrackId {
    if (choice !== this.choice) {
      this.choice = choice;
      this.instead = null;
      // A new shuffle starts with what is playing already.
      this.bag = [];
      if (choice === 'shuffle' && this.track) this.refill();
    }
    if (choice === 'shuffle') return (this.track ??= this.draw());
    if (choice !== 'drive') return (this.track = choice);
    if (this.instead && this.instead.fitting !== fitting) this.instead = null;
    return (this.track = this.instead?.track ?? fitting);
  }

  /** On to another track. Returns the choice from now on: skipping a fixed track chooses the next one. */
  skip(choice: MusicChoice, fitting: MusicTrackId): MusicChoice {
    const track = this.play(choice, fitting);
    if (choice === 'drive') {
      this.instead = { track: after(track), fitting };
      this.track = this.instead.track;
    } else if (choice === 'shuffle') this.track = this.draw();
    else this.track = this.choice = after(track);
    return this.choice!;
  }

  /** A track has played to its end. */
  played(choice: MusicChoice, fitting: MusicTrackId): MusicTrackId {
    if (choice === 'shuffle' && this.choice === 'shuffle') return (this.track = this.draw());
    return this.play(choice, fitting);
  }

  /** All other tracks, in a new order. */
  private refill(): void {
    this.bag = IDS.filter((id) => id !== this.track);
    for (let i = this.bag.length - 1; i > 0; i--) {
      const j = this.rng.int(i + 1);
      [this.bag[i], this.bag[j]] = [this.bag[j]!, this.bag[i]!];
    }
  }

  private draw(): MusicTrackId {
    if (this.bag.length === 0) this.refill();
    return this.bag.shift()!;
  }
}
