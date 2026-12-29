import type { MapId } from './track';
import type { PartSlot, VehicleConfig, VehicleModelId } from './vehicleConfig';

/**
 * The contract between Gameplay (rules and state) and UI (everything drawn over the game).
 *
 * Gameplay changes the view in place; UI reads it once per frame and never writes to it.
 * A part that is null or empty has no system behind it, or the mode does not use it. UI then leaves it out,
 * so shipping a system is enough to make its display appear.
 */

export type Unit = 'points' | 'count' | 'metres' | 'seconds' | 'speed' | 'percent' | 'credits' | 'place';

/** A labelled number. UI formats it, because units and language are the player's choice. `speed` is in m/s. */
export interface Figure {
  readonly label: string;
  readonly value: number;
  readonly unit: Unit;
  /** A new personal best. */
  readonly record?: boolean;
}

/** Performance classes, slowest first, and the highest rating that still fits. Ratings run from 0 to 1000. */
export const RATING_CLASSES = [
  { name: 'Commuter', upTo: 250 },
  { name: 'Street', upTo: 400 },
  { name: 'Club', upTo: 550 },
  { name: 'Sport', upTo: 700 },
  { name: 'Works', upTo: 850 },
  { name: 'Open', upTo: 1000 },
] as const;

export type RatingClass = (typeof RATING_CLASSES)[number]['name'];

export const ratingClass = (rating: number): RatingClass => (RATING_CLASSES.find((c) => rating <= c.upTo) ?? RATING_CLASSES.at(-1)!).name;

/** Seen from above: metres, +x right, +z down the page. The last point joins the first when `closed`. */
export interface TrackShape {
  readonly points: readonly (readonly [x: number, z: number])[];
  readonly closed: boolean;
}

export interface TrackInfo {
  readonly id: string;
  readonly name: string;
  /** One sentence about how it drives. */
  readonly summary: string;
  readonly metres: number;
  readonly corners?: number;
  /** Left out: the city. */
  readonly map?: MapId;
  readonly shape: TrackShape;
}

export interface EventInfo {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly modeId: string;
  readonly trackId: string;
  /** Null for a sprint or an open end. */
  readonly laps: number | null;
  readonly opponents: number;
  /** Highest rating allowed; null when any car may enter. */
  readonly ratingLimit: number | null;
  /** Credits for first place; null until there is an economy. */
  readonly reward: number | null;
  readonly best: Figure | null;
  /** Reputation that opens it. */
  readonly reputation?: number;
  /** Why it cannot be entered yet, as a sentence. Null when it can. */
  readonly locked: string | null;
}

export interface Difficulty {
  /** Chosen until the player picks another one. Without it the first is. */
  readonly standard?: boolean;
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  /** How often the player may go back in time in one event; null is as often as wanted. */
  readonly rewinds?: number | null;
}

/** What the player chooses before a race. Assists are in Preferences. */
export interface RaceSetup {
  /** Null when the player picked a mode on a route rather than one of the events. */
  readonly eventId: string | null;
  readonly modeId: string;
  readonly trackId: string;
  readonly difficultyId: string | null;
  /** Id of a MapOffer.conditions entry, or null when the map offers no choice. The map has loaded with it already. */
  readonly condition: string | null;
  /** The same for MapOffer.times. */
  readonly time: string | null;
}

export interface Entrant {
  readonly place: number;
  readonly name: string;
  readonly car: string;
  readonly rating: number | null;
  readonly player: boolean;
}

/** Everything the dashboard needs. Engine speeds in revolutions per minute. */
export interface Dashboard {
  readonly rpm: number;
  /** Where the red zone starts, and the end of the scale. */
  readonly redline: number;
  readonly maxRpm: number;
  /** Best moment to shift up; the shift light comes on here. */
  readonly shiftAt: number;
  /** -1 reverse, 0 neutral, 1 and up. */
  readonly gear: number;
  /** True while the assist is working, not just switched on. Null when switched off. */
  readonly abs: boolean | null;
  readonly traction: boolean | null;
  readonly stability: boolean | null;
  /** Front left, front right, rear left, rear right. */
  readonly tyres: readonly TyreView[];
}

export interface TyreView {
  /** Degrees Celsius. */
  readonly temperature: number;
  /** The range in which it grips best. */
  readonly ideal: readonly [from: number, to: number];
  /** 0 new .. 1 worn out. */
  readonly wear: number;
  /** 0 gripping .. 1 sliding. */
  readonly slip: number;
}

export interface LapTiming {
  /** Seconds in this lap. */
  readonly current: number;
  readonly last: number | null;
  readonly best: number | null;
  /** The split passed last; UI shows it for a few seconds after `number` or `lap` changes. Negative delta is faster. */
  readonly split: { readonly lap: number; readonly number: number; readonly seconds: number; readonly delta: number | null } | null;
}

export interface MapMarker {
  /** 0..1 along the track. */
  readonly at: number;
  /** 'gone' is not drawn. */
  readonly kind: 'player' | 'rival' | 'ghost' | 'police' | 'gone';
}

/** One line of the running order of an online race. */
export interface Runner {
  /** Plain text: never put it into a page as HTML. */
  readonly name: string;
  readonly player: boolean;
  readonly status: 'driving' | 'finished' | 'gone';
}

export interface ModeInfo {
  readonly id: string;
  readonly name: string;
  /** One sentence: what the player does here. */
  readonly summary: string;
  readonly best: Figure | null;
}

/** The slides of a drift run. The banked points are SimState.score. */
export interface DriftView {
  /** Points of the open combo, before the multiplier. */
  readonly points: number;
  readonly times: number;
  /** 0..1, how much of the clean driving that banks the combo is still to come; 1 while sliding. */
  readonly left: number;
  /** How good the slide under way is: 0 none or too short, 1..3. */
  readonly grade: number;
  /** Sliding right beside a wall. */
  readonly close: boolean;
  /** How often a combo has been banked and lost in this run; UI shows a sign when one of them grows. */
  readonly banked: number;
  readonly lost: number;
  /** Points of the combo banked or lost last, multiplier included. */
  readonly last: number;
}

/** What the running mode tracks. Speed, boost and combo come from SimState. */
export interface SessionView {
  readonly modeId: string;
  /* Optional until the wheeled car and the circuits ship. Absent is the same as null. */
  readonly dashboard?: Dashboard | null;
  readonly timing?: LapTiming | null;
  /** The track being driven, with everybody on it. `markers` keeps its order; the player is drawn on top. */
  readonly map?: { readonly track: TrackInfo; readonly markers: readonly MapMarker[] } | null;
  /** The field before the start. Not null while the cars wait on the grid for UiActions.launch(). */
  readonly grid?: { readonly event: EventInfo; readonly entrants: readonly Entrant[]; readonly note?: string } | null;
  /** Not null when rewinding is allowed. `left` is null when unlimited; `suggested` after a crash or leaving the road. */
  readonly rewind?: { readonly left: number | null; readonly suggested: boolean; readonly active: boolean } | null;
  readonly wrongWay?: boolean;
  readonly place: { readonly now: number; readonly of: number } | null;
  readonly lap: { readonly now: number; readonly of: number } | null;
  /** Metres. `of` is null when the road has no end. */
  readonly distance: { readonly now: number; readonly of: number | null } | null;
  /** Seconds, and whether they run down. */
  readonly clock: { readonly seconds: number; readonly countdown: boolean } | null;
  /** SimState.score and combo count in this mode. */
  readonly scored: boolean;
  /** 0..1, how much of the time to extend the combo is left. */
  readonly comboLeft: number;
  /** PlayerState.damage counts in this mode. */
  readonly damage: boolean;
  /** Police attention, 0..5, in steps or anything between. */
  readonly heat: number | null;
  /** Seconds until the start signal, 0 once it is given. */
  readonly startsIn?: number | null;
  /** Seconds to the opponent ahead and behind; null when there is none. */
  readonly gap?: { readonly ahead: number | null; readonly behind: number | null } | null;
  /** Seconds against the ghost; negative is faster. */
  readonly delta?: number | null;
  /** 0..1, how close the police are to an arrest. */
  readonly bust?: number | null;
  readonly drift?: DriftView | null;
  /** Everybody in an online race, first place first. */
  readonly order?: readonly Runner[] | null;
  /** This player's time once over the line of an online race, while the others are still driving. */
  readonly finished?: number | null;
}

export interface ResultsView {
  readonly modeId: string;
  /** For example 'Run complete' or 'Busted'. */
  readonly title: string;
  readonly place: { readonly now: number; readonly of: number } | null;
  /** The figure that decides the mode, shown large. */
  readonly headline: Figure;
  /** How often the player went back in time. More than zero is never a best result. */
  readonly rewinds?: number;
  /** Final order. Seconds are null for a car that did not finish. */
  readonly standings?: readonly (Omit<Entrant, 'place'> & { readonly place: number | null; readonly seconds: number | null; readonly bestLap: number | null })[];
  readonly figures: readonly Figure[];
  /** Credits earned, by reason. Empty until there is an economy. */
  readonly rewards: readonly Figure[];
  /** After a win: the difficulty to try next. It is preselected from now on. */
  readonly nextDifficulty?: string | null;
  /** Whether the run can be watched again with `replay`. */
  readonly replay?: boolean;
}

/** 0..1 for the bar, `text` for the reading beside it. */
export interface CarStat {
  readonly label: string;
  readonly value: number;
  readonly text: string;
  /** For a speed, m/s: UI then writes it in the player's units instead of `text`. */
  readonly speed?: number;
}

export interface CarOffer {
  readonly model: VehicleModelId;
  readonly name: string;
  readonly summary: string;
  /** What it is for, in two or three words. */
  readonly strength?: string | undefined;
  readonly stats: readonly CarStat[];
  readonly rating?: number | null;
  /** Null once owned. */
  readonly price: number | null;
}

export interface PartOffer {
  readonly slot: PartSlot;
  readonly id: string;
  /** Null once owned. */
  readonly price: number | null;
}

/** One place on the car that can be improved, such as the brakes, with the kits that fit. The first is stock. */
export interface UpgradeTrack {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly options: readonly UpgradeOption[];
}

export interface UpgradeOption {
  readonly id: string;
  readonly label: string;
  readonly fitted: boolean;
  /** Null once owned. */
  readonly price: number | null;
  /** The rating of the car with this fitted. */
  readonly rating: number;
  /** The car's figures with this fitted, in the order of GarageView.stats. */
  readonly stats: readonly CarStat[];
}

export interface TuningItem {
  readonly id: string;
  readonly label: string;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly stock: number;
  /** What moving it does, in the player's words: ['Softer', 'Stiffer']. */
  readonly ends: readonly [low: string, high: string];
  /** The part it needs, as a sentence. Null when it can be changed. */
  readonly locked: string | null;
}

/** One page of the tuning screen, such as gearing or springs. */
export interface TuningGroup {
  readonly id: string;
  readonly label: string;
  /** One or two sentences on what it changes about the driving. */
  readonly help: string;
  readonly items: readonly TuningItem[];
}

export interface GarageView {
  /** The saved look of the selected car. Do not edit: copy it, preview the copy, then save. */
  readonly config: VehicleConfig;
  /** Null until there is an economy; everything is free then. */
  readonly credits: number | null;
  readonly cars: readonly CarOffer[];
  readonly parts: readonly PartOffer[];
  /** The selected car as it stands. */
  readonly rating?: number | null;
  readonly stats?: readonly CarStat[];
  readonly upgrades: readonly UpgradeTrack[];
  readonly tuning?: readonly TuningGroup[];
}

/** The camera of photo mode. Turning around the car is not part of it: that follows the mouse and the right stick directly. */
export interface PhotoSettings {
  /** Metres from the middle of the car. */
  readonly distance: number;
  /** Degrees from top to bottom of the picture. */
  readonly lens: number;
  /** Radians. */
  readonly tilt: number;
}

export const PHOTO_RANGE = { distance: [2.9, 14], lens: [14, 80], tilt: [-0.6, 0.6] } as const satisfies Record<keyof PhotoSettings, readonly [number, number]>;

export interface ReplayView {
  /** Seconds. */
  readonly now: number;
  readonly of: number;
  /** The camera in use. */
  readonly camera: string;
  readonly paused: boolean;
  /** 1 is as it was driven. */
  readonly speed: number;
}

export interface MusicView {
  /** The name of the track that is on. */
  readonly track: string;
  /** False while the music is muted or turned all the way down. */
  readonly on: boolean;
}

export interface UiView {
  /** Null or absent without sound. */
  readonly music?: MusicView | null;
  readonly modes: readonly ModeInfo[];
  /** With events, UI leads through track, event, car, assists and grid. Without, it lists the modes. */
  readonly events?: readonly EventInfo[];
  readonly tracks?: readonly TrackInfo[];
  readonly difficulties?: readonly Difficulty[];
  /** Null outside a run. */
  readonly session: SessionView | null;
  /** Set from the end of a run until the next one starts or the player quits. */
  readonly results: ResultsView | null;
  readonly garage: GarageView;
  /** Not null while the last run is shown again: UI hides everything but its hints. */
  readonly replay?: ReplayView | null;
  /** True while the player takes pictures of the paused run: UI hides everything but its hints. */
  readonly photo?: boolean;
  /** How the camera of photo mode stands. */
  readonly photoCamera?: PhotoSettings;
  /** What the player has earned so far. It opens events; null or absent without a career. */
  readonly reputation?: number | null;
  /** What happened to the saved game on this visit, if the player should know. */
  readonly saveNotice?: SaveNotice | null;
}

/** What is in a saved game. */
export interface SaveSummary {
  /** When it was written, as an ISO date. */
  readonly saved: string | null;
  readonly credits: number;
  readonly reputation: number;
  /** The names of the cars that have been bought. */
  readonly cars: readonly string[];
}

/** Everything UI may ask for. Buying returns false when the rules refuse. */
export interface UiActions {
  start(modeId: string): void;
  /**
   * Puts the cars on the grid of an event, or starts at once if the mode has no grid. The route is loaded already:
   * going to another one reloads the page, and UI calls this on arrival.
   */
  enter?(setup: RaceSetup): void;
  /** Extra reward for this difficulty and the chosen assists: 0.25 is 25 % more. Null without an economy. */
  bonus?(setup: RaceSetup): number | null;
  /** From the grid into the countdown. */
  launch?(): void;
  /** Held down to go back in time. */
  rewind?(on: boolean): void;
  pause(): void;
  /** While a menu is up in a race that goes on: keys and pad do not drive the car, which rolls. */
  handsOff?(on: boolean): void;
  /** On to another music track. */
  nextTrack?(): void;
  /** From the pause into photo mode and back. Drag and the right stick turn the camera, the wheel moves it; everything else comes from `setPhoto`. */
  photo?(on: boolean): void;
  /** Values outside PHOTO_RANGE stop at its ends. */
  setPhoto?(change: Partial<PhotoSettings>): void;
  /** Saves the picture on screen as a file, without the interface. */
  takePhoto?(): void;
  resume(): void;
  /** Shows the last run again, from its results, and goes back to them. The camera key changes the camera. */
  replay?(on: boolean): void;
  setReplay?(change: { readonly paused?: boolean; readonly speed?: number }): void;
  /** The next camera of the replay. */
  nextReplayCamera?(): void;
  /** Starts the current or the last mode again. */
  restart(): void;
  /** Ends the run early and shows its results. */
  finish(): void;
  /** Back to the title. */
  quit(): void;
  saveConfig(config: VehicleConfig): void;
  buyCar(model: VehicleModelId): boolean;
  buyPart(slot: PartSlot, id: string): boolean;
  /** Buys the kit if needed and fits it. */
  fitUpgrade?(trackId: string, optionId: string): boolean;
  tune?(itemId: string, value: number): void;
  /** Back to stock: one page, or everything. */
  resetTuning?(groupId?: string): void;
  selectCar?(model: VehicleModelId): void;
  /** The career, best results, ghosts and preferences as the text of a file. */
  exportSave?(): string;
  /** What is in such a file, or a sentence on why it cannot be used. */
  inspectSave?(text: string): SaveSummary | string;
  /** Replaces the present save, which becomes the backup. True when it worked: reload the page then. */
  importSave?(text: string): boolean;
  /** What was there before the last import. */
  inspectBackup?(): SaveSummary | null;
  /** Swaps the backup and the present save. True when it worked: reload the page then. */
  restoreBackup?(): boolean;
  /** The saved games that have been put aside. */
  keptSaves?(): readonly KeptSave[];
}

/**
 * Why the saved game is not as the player left it: an earlier copy was read, or nothing could be and the game starts
 * anew, a damaged one was put aside during the visit, it is from a newer version, it is left as it is because there is
 * no room to copy it, or the browser does not let the game save at all.
 */
export type SaveNotice = 'earlier' | 'restarted' | 'kept' | 'newer' | 'untouched' | 'unsaved';

/** A saved game that was put aside, as the text of a file. */
export interface KeptSave {
  /** From a newer version of the game, one that this version can load, or one that cannot be read. */
  readonly kind: 'newer' | 'loadable' | 'unreadable';
  readonly file: string;
}

export interface GameUi {
  readonly view: UiView;
  readonly actions: UiActions;
}

/**
 * Systems that UI cannot detect by itself. Flip yours in the PR that ships it, and its controls appear.
 * Development builds can look at all of them with `?mock=1`.
 */
export const SHIPPED = {
  /** Graphics: GraphicsSettings that change the picture. */
  motionBlur: true,
  lensDrops: true,
  dynamicResolution: true,
  /** Gameplay: sound that follows Preferences.volume. */
  audio: true,
  /** Vehicles: the parts of VehicleConfig that are visible on the car. */
  paint: true,
  finish: true,
  wear: true,
  livery: true,
  number: true,
  /** Body parts: the spoiler and the ride height. */
  parts: true,
  /** Window tint, headlamp and underglow colours, and the colours of the cabin. */
  colors: true,
  /** Rims, rim size, tyres and the colours of rims and calipers. */
  wheels: true,
  models: true,
  /** Gameplay: driving aids and controls that do something. UI hides the switch and the key until then. */
  abs: true,
  traction: true,
  stability: true,
  brakingAssist: false,
  steeringAssist: true,
  racingLine: false,
  damageLevel: false,
  gearbox: true,
  clutch: false,
  cameraViews: true,
  lookBack: true,
  rewind: true,
  steeringResponse: true,
  pedalDeadzones: true,
  vibration: true,
  /** Left over from the hovercar. */
  boost: false,
};
