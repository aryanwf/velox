/** Who is at the wheel of the traffic. A new vehicle only needs a row in TYPE_DRIVERS, a new character one in CHARACTERS. */
export type Kind = 'commuter' | 'hurried' | 'careful' | 'lorry' | 'drifter' | 'pair';

/** From, to. */
type Range = readonly [number, number];

export interface Character {
  /** Cruising speed on city streets, m/s. */
  readonly city: Range;
  /** The same on wide roads; null is what the lane is driven at. */
  readonly wide: Range | null;
  /** Seconds of distance kept. */
  readonly headway: Range;
  /** How readily they change lanes, 0..1. */
  readonly restless: Range;
  /** Seconds between two looks at the other lanes. */
  readonly think: Range;
  /** Seconds of indicator before moving over. */
  readonly signal: number;
  /** Stuck behind someone this close, m, and this much slower than they like, m/s, they think of overtaking. */
  readonly impatient: Range;
  /** Room wanted in the lane moved to; 1 is daring. */
  readonly caution: number;
  /** Moves out of the way of somebody fast who is still far behind. */
  readonly yields: boolean;
  /** Goes back to the slow side, on the right, when there is room. */
  readonly keepsRight: boolean;
  /** Share of the others' speed in bends. */
  readonly bends: number;
  /** How far it wanders in its lane: 0 not at all .. 1 up to the lines. */
  readonly wanders: number;
  /** Dabs the brakes now and then for nothing. */
  readonly dabs: boolean;
}

const COMMUTER: Character = {
  city: [25, 30], wide: null, headway: [0.9, 1.4], restless: [0, 0.7], think: [0.4, 1.1], signal: 1.1,
  impatient: [45, 1.5], caution: 1.6, yields: true, keepsRight: false, bends: 1, wanders: 0, dabs: false,
};

export const CHARACTERS: Readonly<Record<Kind, Character>> = {
  commuter: COMMUTER,
  /** Much faster than the rest, close behind, always looking for the quicker lane. */
  hurried: { ...COMMUTER, city: [33, 38], wide: [39, 45], headway: [0.5, 0.7], restless: [0.9, 1], think: [0.2, 0.5], signal: 0.8, impatient: [65, 1.5], caution: 1.3, yields: false, bends: 1.15 },
  /** Slow, far behind the car in front, on the slow side, early on the brakes. */
  careful: { ...COMMUTER, city: [18, 21], wide: [20.5, 23], headway: [2.2, 2.7], restless: [0, 0.15], signal: 1.6, keepsRight: true, bends: 0.85 },
  /** Heavy vehicles, which take their time to pass each other. */
  lorry: { ...COMMUTER, city: [19, 24], wide: [20, 25], headway: [1.4, 1.6], restless: [0.1, 0.2], signal: 2.2, impatient: [45, 0.6], yields: false, keepsRight: true },
  /** All over its lane, and on the brakes for no reason. */
  drifter: { ...COMMUTER, city: [22, 26], wide: [24, 28], restless: [0, 0.2], yields: false, wanders: 0.85, dabs: true },
  /** Two who race each other. */
  pair: { ...COMMUTER, city: [31, 31], wide: [35, 35], headway: [0.6, 0.6], restless: [1, 1], think: [0.3, 0.6], signal: 0.9, impatient: [55, 1], caution: 1.3, yields: false, bends: 1.1 },
};

/** Shares of the characters among the drivers of each vehicle, by its name in TRAFFIC_SPECS. Others are commuters. */
export const TYPE_DRIVERS: Readonly<Record<string, readonly (readonly [Kind, number])[]>> = {
  coupe: [['hurried', 0.65], ['commuter', 0.35]],
  sedan: [['commuter', 0.45], ['careful', 0.25], ['drifter', 0.15], ['hurried', 0.15]],
  suv: [['commuter', 0.4], ['hurried', 0.25], ['drifter', 0.2], ['careful', 0.15]],
  van: [['hurried', 0.45], ['commuter', 0.35], ['drifter', 0.2]],
  pickup: [['careful', 0.35], ['drifter', 0.35], ['commuter', 0.3]],
  taxi: [['hurried', 0.6], ['commuter', 0.4]],
  icecream: [['careful', 1]],
  rustbucket: [['drifter', 0.6], ['careful', 0.4]],
  towtruck: [['lorry', 1]],
  parcelvan: [['hurried', 0.7], ['commuter', 0.3]],
  tuner: [['hurried', 1]],
  camper: [['careful', 1]],
  canoecar: [['careful', 1]],
  mattresscar: [['careful', 1]],
  truck: [['lorry', 1]],
  bus: [['lorry', 1]],
  lorry: [['lorry', 1]],
  coach: [['lorry', 1]],
};

/** The vehicle that the pair drives. */
export const PAIR_VEHICLE = 'coupe';

/** `roll` 0..1 picks among the shares. */
export function driverOf(vehicle: string, roll: number): Kind {
  const shares = TYPE_DRIVERS[vehicle];
  if (!shares) return 'commuter';
  let left = roll;
  for (let i = 0; i < shares.length; i++) {
    left -= shares[i]![1];
    if (left < 0) return shares[i]![0];
  }
  return shares[shares.length - 1]![0];
}
