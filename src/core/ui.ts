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

export interface ModeInfo {
  readonly id: string;
  readonly name: string;
  /** One sentence: what the player does here. */
  readonly summary: string;
  readonly best: Figure | null;
}

/** What the running mode tracks. Speed, boost and combo come from SimState. */
export interface SessionView {
  readonly modeId: string;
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
}

export interface ResultsView {
  readonly modeId: string;
  /** For example 'Run complete' or 'Busted'. */
  readonly title: string;
  readonly place: { readonly now: number; readonly of: number } | null;
  /** The figure that decides the mode, shown large. */
  readonly headline: Figure;
  readonly figures: readonly Figure[];
  /** Credits earned, by reason. Empty until there is an economy. */
  readonly rewards: readonly Figure[];
}

/** 0..1 for the bar, `text` for the reading beside it. */
export interface CarStat {
  readonly label: string;
  readonly value: number;
  readonly text: string;
}

export interface CarOffer {
  readonly model: VehicleModelId;
  readonly name: string;
  readonly summary: string;
  readonly stats: readonly CarStat[];
  /** Null once owned. */
  readonly price: number | null;
}

export interface PartOffer {
  readonly slot: PartSlot;
  readonly id: string;
  /** Null once owned. */
  readonly price: number | null;
}

export interface UpgradeTrack {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly level: number;
  readonly maxLevel: number;
  /** Null at the highest level. */
  readonly price: number | null;
  /** `now` and `next` are what the car does before and after buying the next level. */
  readonly effects: readonly { readonly label: string; readonly now: CarStat; readonly next: CarStat | null }[];
}

export interface GarageView {
  /** The saved look of the selected car. Do not edit: copy it, preview the copy, then save. */
  readonly config: VehicleConfig;
  /** Null until there is an economy; everything is free then. */
  readonly credits: number | null;
  readonly cars: readonly CarOffer[];
  readonly parts: readonly PartOffer[];
  readonly upgrades: readonly UpgradeTrack[];
}

export interface UiView {
  readonly modes: readonly ModeInfo[];
  /** Null outside a run. */
  readonly session: SessionView | null;
  /** Set from the end of a run until the next one starts or the player quits. */
  readonly results: ResultsView | null;
  readonly garage: GarageView;
}

/** Everything UI may ask for. Buying returns false when the rules refuse. */
export interface UiActions {
  start(modeId: string): void;
  pause(): void;
  resume(): void;
  /** Starts the current or the last mode again. */
  restart(): void;
  /** Ends the run early and shows its results. */
  finish(): void;
  /** Back to the title. */
  quit(): void;
  saveConfig(config: VehicleConfig): void;
  buyCar(model: VehicleModelId): boolean;
  buyPart(slot: PartSlot, id: string): boolean;
  buyUpgrade(id: string): boolean;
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
  motionBlur: false,
  lensDrops: false,
  dynamicResolution: false,
  /** Gameplay: sound that follows Preferences.volume. */
  audio: true,
  /** Vehicles: the parts of VehicleConfig that are visible on the car. */
  paint: true,
  finish: true,
  wear: true,
  livery: true,
  number: true,
  parts: false,
  models: false,
};
