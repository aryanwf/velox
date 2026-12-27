import { Color, DynamicDrawUsage, InstancedMesh, Matrix4, type BufferGeometry, type Material, type Scene, type Vector4 } from 'three';
import type { Rng } from '../../core/rng';
import { LAYER } from '../../core/stages';
import { VIEW, type CrossSection } from './section';

/** m/s from the lane at the median outwards. Trucks keep to the outer two. */
export const LANE_SPEED = [38, 33, 28, 24] as const;

const PAINT = [0x0b0c0e, 0x16191d, 0x3a3f44, 0x6d7276, 0x9b9e9e, 0xb9bab4, 0x12233a, 0x5a1512].map((hex) => new Color(hex));
const HEADLIGHT = new Color(1, 0.96, 0.88);
const BLUISH = new Color(0.82, 0.91, 1);

interface Car {
  readonly lane: number;
  /** Where it was at time 0. */
  readonly s: number;
  readonly wander: number;
  readonly truck: boolean;
  readonly paint: Color;
  readonly lamp: Color;
}

/**
 * The traffic beyond the median. Nobody can touch it, so it is a pure function of time:
 * every lane rolls past as one long convoy with uneven gaps.
 */
export class Oncoming {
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
    for (let lane = 0; lane < c.farLanes; lane++) {
      const outer = lane >= c.farLanes - 2;
      for (let s = rng.range(0, 40); s < c.lap - 25; ) {
        const truck = outer && rng.chance(0.24);
        this.cars.push({
          lane, s, truck,
          wander: rng.range(-0.35, 0.35),
          paint: PAINT[rng.int(PAINT.length)]!,
          lamp: rng.chance(0.4) ? BLUISH : HEADLIGHT,
        });
        s += (truck ? 24 : 12) + LANE_SPEED[lane]! * (rng.chance(0.55) ? rng.range(0.5, 1) : rng.range(1.2, 4));
      }
    }
    const make = (geometry: BufferGeometry, material: Material, max: number, name: string) => {
      const mesh = new InstancedMesh(geometry, material, max);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, HEADLIGHT);
      // Across the median nobody sees whether they throw a shadow, and there are hundreds of them.
      mesh.receiveShadow = true;
      mesh.name = `highway-${name}`;
      mesh.frustumCulled = false;
      mesh.layers.set(LAYER.DETAIL_NO_REFLECT);
      scene.add(mesh);
      return mesh;
    };
    this.bodies = make(shapes.car, solid, 320, 'oncoming-cars');
    this.trucks = make(shapes.truck, solid, 80, 'oncoming-trucks');
    this.lamps = make(shapes.lamp, glow, 800, 'oncoming-lamps');
  }

  /** Writes the cars in view, and the nearest ones into `beams` from index `used`. Returns how many beams are used then. */
  update(time: number, playerS: number, toZ: (s: number) => number, beams: Vector4[], used: number): number {
    const { c, bodies, trucks, lamps, matrix } = this;
    const from = playerS - 40;
    let cars = 0;
    let heavy = 0;
    let lights = 0;
    for (const car of this.cars) {
      const ahead = (((car.s - LANE_SPEED[car.lane]! * time - from) % c.lap) + c.lap) % c.lap;
      if (ahead > VIEW.ahead) continue;
      const z = toZ(from + ahead);
      const x = c.farInner - (car.lane + 0.5) * c.laneWidth + car.wander;
      matrix.makeTranslation(x, 0, z);
      if (car.truck) {
        if (heavy === trucks.instanceMatrix.count) continue;
        trucks.setMatrixAt(heavy, matrix);
        trucks.setColorAt(heavy++, car.paint);
      } else {
        if (cars === bodies.instanceMatrix.count) continue;
        bodies.setMatrixAt(cars, matrix);
        bodies.setColorAt(cars++, car.paint);
      }
      if (lights + 2 <= lamps.instanceMatrix.count) {
        for (const side of [-1, 1]) {
          matrix.makeTranslation(x + side * (car.truck ? 0.95 : 0.68), car.truck ? 0.85 : 0.68, z + (car.truck ? 5.6 : 2.35));
          lamps.setMatrixAt(lights, matrix);
          lamps.setColorAt(lights++, car.lamp);
        }
      }
      if (ahead < 200 && used < beams.length) beams[used++]!.set(x, z, 0, -1);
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
