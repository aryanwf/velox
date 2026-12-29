import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { conePose, createConePose, KNOCK_FIELDS, KNOCK_SLOTS, type ConeKnocks } from '../../core/cones';
import { shoulderCones } from '../../core/motorway';
import type { Track } from '../../core/track';
import { createSpot, type LapProps, type Spot } from './lapProps';
import { onRiver } from './landmarks';
import { vergeHeight } from './terrain';

/** Height of the point a cone tumbles about, and how far that is above the ground when it lies on its side. */
const MIDDLE = 0.35;
const LYING = 0.2;
const ONE = new Vector3(1, 1, 1);

/** What one record of a knock has moved in the picture. */
interface Moved {
  readonly spot: Spot;
  cone: number;
  lap: number;
  time: number;
  /** It lay still when it was drawn last, this long after the hit. */
  done: boolean;
  age: number;
}

/** Draws the knocked cones where they are by now, over their places among the standing ones. */
export class LooseCones {
  private readonly moved: readonly Moved[] = Array.from({ length: KNOCK_SLOTS }, () => ({ spot: createSpot(), cone: -1, lap: 0, time: 0, done: false, age: 0 }));
  private readonly found = createSpot();
  private readonly pose = createConePose();
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');

  constructor(
    private readonly track: Track,
    private readonly props: LapProps,
  ) {}

  /** `lap` is the one that the view starts in. */
  show(knocks: ConeKnocks, time: number, lap: number): void {
    const { slots } = knocks;
    // First everything that no longer belongs where it was put goes back, so that nothing is put back over another.
    for (let i = 0; i < KNOCK_SLOTS; i++) {
      const moved = this.moved[i]!;
      if (moved.cone < 0) continue;
      const k = i * KNOCK_FIELDS;
      const same = slots[k] === moved.cone + 1 && slots[k + 1] === moved.lap && slots[k + 2] === moved.time && time > moved.time;
      const { window, index, fills } = moved.spot;
      if (same && this.find(moved.cone, moved.lap - lap, this.found) && this.found.window === window && this.found.index === index && this.found.fills === fills) continue;
      this.props.restore(moved.spot, moved.cone);
      moved.cone = -1;
    }
    for (let i = 0; i < KNOCK_SLOTS; i++) {
      const k = i * KNOCK_FIELDS;
      const cone = slots[k]! - 1;
      const age = time - slots[k + 2]!;
      const moved = this.moved[i]!;
      // Not yet hit at the time on screen, or already drawn where it lies.
      if (cone < 0 || !(age > 0) || (moved.cone >= 0 && moved.done && age >= moved.age)) continue;
      if (!this.find(cone, slots[k + 1]! - lap, moved.spot)) continue;
      moved.cone = cone;
      moved.age = age;
      moved.lap = slots[k + 1]!;
      moved.time = slots[k + 2]!;
      moved.done = !this.draw(knocks, i, cone, age);
    }
  }

  private find(cone: number, ahead: number, out: Spot): boolean {
    return (ahead === 0 || ahead === 1) && this.props.find(cone, ahead === 1, out);
  }

  /** Returns whether it still moves. */
  private draw(knocks: ConeKnocks, slot: number, id: number, age: number): boolean {
    const { track, matrix, position, rotation, angles } = this;
    const cone = shoulderCones(track)[id]!;
    const edge = track.edge(cone.s, 1);
    const { s, x, y, tip, turn, moving } = conePose(cone, edge, knocks, slot, age, this.pose);
    // Beyond the paved edge it lies on the snow heaped up there; on the bridge there is a bare ledge.
    const ground = x > edge && !onRiver(s) ? Math.max(0, vergeHeight(track.length, s, 1, x - edge)) : 0;
    rotation.setFromEuler(angles.set(-tip, turn, 0));
    // Turned about its middle, which sinks as it comes to lie on its side.
    position.set(0, -MIDDLE, 0).applyQuaternion(rotation);
    position.x += x;
    position.y += ground + y + MIDDLE * Math.abs(Math.cos(tip)) + LYING * Math.abs(Math.sin(tip));
    position.z += this.moved[slot]!.spot.start - s;
    this.props.move(this.moved[slot]!.spot, matrix.compose(position, rotation, ONE));
    return moving;
  }
}
