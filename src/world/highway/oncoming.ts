import { Color, DynamicDrawUsage, InstancedMesh, Matrix4, type BufferGeometry, type Material, type Scene, type Vector4 } from 'three';
import type { Rng } from '../../core/rng';
import { LAYER } from '../../core/stages';
import type { OncomingVehicle, VehicleSpec } from '../../core/types';
import { TRAFFIC_SPECS } from '../../core/vehicleSpecs';
import { VIEW, type CrossSection } from './section';

/** m/s from the lane at the median outwards. */
export const LANE_SPEED = [38, 33, 28, 24] as const;
/** Metres up to which Vehicles draws the real models. Further away a car is under four pixels wide, and a box will do. */
const MODELS = 500;
/** The most of them at once. Vehicles draws no more than this either. */
const MAX_MODELS = 64;
const HEAVY = 5000;
/** Metres behind the player to which they are kept, for the view back. */
const BEHIND = 95;

type Share = readonly [number, number, number, number];
/** How common each type is, by lane from the median outwards. */
const MIX: Readonly<Record<string, Share>> = {
  sedan: [5, 5, 4, 3],
  suv: [3, 4, 3, 2],
  coupe: [4, 2, 1, 0.5],
  van: [0, 1, 2, 2.5],
  truck: [0, 0, 1.2, 3],
  bus: [0, 0, 0.2, 0.3],
  coach: [0, 0, 0.6, 0.8],
  lorry: [0, 0, 1, 3.2],
  pickup: [0.5, 1.5, 2, 1.5],
  taxi: [0.5, 0.5, 0.3, 0.2],
  icecream: [0, 0, 0.05, 0.3],
  towtruck: [0, 0, 0.2, 0.7],
  rustbucket: [0, 0.2, 0.6, 1],
  parcelvan: [0, 0.3, 0.7, 0.8],
  tuner: [0.8, 0.4, 0.1, 0],
  canoecar: [0.1, 0.4, 0.5, 0.4],
  mattresscar: [0, 0.1, 0.4, 0.5],
  camper: [0, 0.1, 0.9, 1.6],
  // Never ordinary traffic.
  police: [0, 0, 0, 0],
};
/** A type that is new in TRAFFIC_SPECS joins by itself: heavy ones in the slow lanes, others anywhere. */
export const shareOf = ({ name, mass }: Pick<VehicleSpec, 'name' | 'mass'>): Share => MIX[name] ?? (mass > HEAVY ? [0, 0, 0.8, 2] : [1, 1.5, 1.5, 1]);

/** Distant boxes, which only have to be dark or light. */
const PAINT = [0x0b0c0e, 0x3a3f44, 0x6d7276, 0xb9bab4, 0x12233a, 0x5a1512].map((hex) => new Color(hex));
const HEADLIGHT = new Color(1, 0.96, 0.88);
const BLUISH = new Color(0.82, 0.91, 1);

interface Car {
  readonly lane: number;
  /** Where it was at time 0. */
  readonly s: number;
  readonly wander: number;
  readonly type: number;
  /** Picks paint and dirt. */
  readonly variant: number;
  readonly lamp: Color;
}

/** One lane's convoy for the whole lap, with uneven gaps. */
export function planConvoy(lane: number, lap: number, rng: Rng): Car[] {
  const shares = TRAFFIC_SPECS.map((spec) => shareOf(spec)[lane] ?? 0);
  const total = shares.reduce((a, b) => a + b, 0);
  const cars: Car[] = [];
  for (let s = rng.range(0, 40); s < lap - 30; ) {
    let left = rng.next() * total;
    const type = Math.max(0, shares.findIndex((share) => (left -= share) < 0));
    cars.push({ lane, s, type, variant: rng.next(), wander: rng.range(-0.35, 0.35), lamp: rng.chance(0.4) ? BLUISH : HEADLIGHT });
    s += TRAFFIC_SPECS[type]!.length + 8 + LANE_SPEED[lane]! * (rng.chance(0.55) ? rng.range(0.5, 1) : rng.range(1.2, 4));
  }
  return cars;
}

/**
 * The traffic beyond the median. Nobody can touch it, so it is a pure function of time. This decides who drives where
 * and draws their headlights; the cars themselves are drawn by Vehicles, up to MODELS metres away.
 */
export class Oncoming {
  /** Read by Vehicles in the same frame. Always the same array. */
  readonly vehicles: OncomingVehicle[] = [];
  private readonly spare: { -readonly [K in keyof OncomingVehicle]: OncomingVehicle[K] }[] = Array.from({ length: MAX_MODELS }, () => ({ s: 0, x: 0, yaw: Math.PI, type: 0, variant: 0 }));
  private readonly cars: Car[] = [];
  private readonly bodies: InstancedMesh;
  private readonly trucks: InstancedMesh;
  private readonly lamps: InstancedMesh;
  private readonly matrix = new Matrix4();

  constructor(
    scene: Scene,
    private readonly c: CrossSection,
    rng: Rng,
    shapes: { readonly car: BufferGeometry; readonly truck: BufferGeometry; readonly lamp: BufferGeometry },
    solid: Material,
    glow: Material,
  ) {
    for (let lane = 0; lane < c.farLanes; lane++) this.cars.push(...planConvoy(lane, c.lap, rng));
    const make = (geometry: BufferGeometry, material: Material, max: number, name: string) => {
      const mesh = new InstancedMesh(geometry, material, max);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, HEADLIGHT);
      // Too far away for a shadow. Render leaves meshes alone that have chosen.
      mesh.receiveShadow = true;
      mesh.name = `highway-${name}`;
      mesh.frustumCulled = false;
      mesh.layers.set(LAYER.DETAIL_NO_REFLECT);
      scene.add(mesh);
      return mesh;
    };
    this.bodies = make(shapes.car, solid, 320, 'oncoming-cars');
    this.trucks = make(shapes.truck, solid, 120, 'oncoming-trucks');
    this.lamps = make(shapes.lamp, glow, 800, 'oncoming-lamps');
  }

  /** Places everyone in view, and the nearest ones into `beams` from index `used`. Returns how many beams are used then. */
  update(time: number, playerS: number, toZ: (s: number) => number, beams: Vector4[], used: number): number {
    const { c, bodies, trucks, lamps, matrix, vehicles, spare } = this;
    const from = playerS - BEHIND;
    let cars = 0;
    let heavy = 0;
    let lights = 0;
    vehicles.length = 0;
    for (const car of this.cars) {
      const ahead = (((car.s - LANE_SPEED[car.lane]! * time - from) % c.lap) + c.lap) % c.lap;
      if (ahead > VIEW.ahead) continue;
      const spec = TRAFFIC_SPECS[car.type]!;
      const s = from + ahead;
      const z = toZ(s);
      const x = c.farInner - (car.lane + 0.5) * c.laneWidth + car.wander;
      if (ahead < BEHIND + MODELS && vehicles.length < MAX_MODELS) {
        const model = spare[vehicles.length]!;
        model.s = s;
        model.x = x;
        model.type = car.type;
        model.variant = car.variant;
        vehicles.push(model);
      } else {
        const mesh = spec.mass > HEAVY ? trucks : bodies;
        const i = mesh === trucks ? heavy : cars;
        if (i < mesh.instanceMatrix.count) {
          mesh.setMatrixAt(i, matrix.makeTranslation(x, 0, z));
          mesh.setColorAt(i, PAINT[Math.floor(car.variant * PAINT.length)]!);
          if (mesh === trucks) heavy++;
          else cars++;
        }
      }
      if (lights + 2 <= lamps.instanceMatrix.count) {
        const height = Math.min(0.95, 0.25 + spec.height * 0.26);
        for (const side of [-1, 1]) {
          lamps.setMatrixAt(lights, matrix.makeTranslation(x + side * (spec.width / 2 - 0.3), height, z + spec.length / 2 + 0.06));
          lamps.setColorAt(lights++, car.lamp);
        }
      }
      // The few beams are for those that the player is about to meet.
      if (s > playerS - 14 && s < playerS + 186 && used < beams.length) beams[used++]!.set(x, z, 0, -1);
    }
    for (const [mesh, count] of [[bodies, cars], [trucks, heavy], [lamps, lights]] as const) {
      mesh.count = count;
      for (const [data, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3]] as const) {
        data.clearUpdateRanges();
        data.addUpdateRange(0, count * size);
        data.needsUpdate = true;
      }
    }
    return used;
  }
}
