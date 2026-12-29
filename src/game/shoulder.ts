import { CONE_RADIUS, scatter, type ConeKnocks } from '../core/cones';
import type { GameEvents } from '../core/events';
import { shoulderSites, type ShoulderBox, type ShoulderSite } from '../core/motorway';
import type { Track } from '../core/track';
import { collideOn, type Body, type Contact } from './contact';

/** Metres short of the nearest thing from which a car counts as near the shoulder. */
const STRAY = 0.8;
/** A cone takes this share of a car's speed with it, and at most this much of it in m/s. */
const CONE_DRAG = 0.004;
const CONE_DRAG_MOST = 0.12;

/** Something that stands on the shoulder, as the cars and drivers see it. No impulse moves it. */
export class Standing implements Body {
  s = 0;
  x = 0;
  yaw = 0;
  speed = 0;
  vx = 0;
  yawRate = 0;
  readonly mass = 1e9;
  readonly inertia = 1e12;
  readonly halfLength: number;
  readonly halfWidth: number;
  /** Tells drivers that it will not get out of the way. */
  readonly fixed = true;
  /** What of it a car cannot get through; at works less than what drivers see. */
  readonly parts: readonly Standing[];

  constructor(
    readonly site: ShoulderSite,
    readonly box: ShoulderBox = site.box,
  ) {
    this.halfLength = box.halfLength;
    this.halfWidth = box.halfWidth;
    this.parts = box === site.box ? site.solid.map((solid) => (solid === box ? this : new Standing(site, solid))) : [];
    this.settle();
  }

  settle(): void {
    this.s = this.box.s;
    this.x = this.box.x;
    this.yaw = this.speed = this.vx = this.yawRate = 0;
  }
}

/** What stands on the shoulder of the motorway, for the cars: where it is, and what happens to whoever hits it. */
export class Shoulder {
  private readonly all: readonly Standing[];
  /** What is within reach of the racers, placed on their lap. */
  readonly near: Standing[] = [];
  /** The solid parts of those, for the cameras: between the cones there is room. */
  readonly solid: Standing[] = [];
  /** How far right of the centre line a car's side has to be before drivers need to look for what stands there. */
  private readonly watched: number;
  /** How far right a car has to reach to touch a cone. */
  private readonly coned: number;

  constructor(private readonly track?: Track) {
    this.all = track ? shoulderSites(track).map((site) => new Standing(site)) : [];
    this.watched = Math.min(...this.all.map((o) => o.site.box.x - o.halfWidth)) - STRAY;
    this.coned = Math.min(...this.all.flatMap((o) => o.site.cones.map((cone) => cone.x))) - CONE_RADIUS;
  }

  /** Whether any of the cars has left the lanes towards what stands on the shoulder. */
  strayed(cars: readonly Body[]): boolean {
    for (let i = 0; i < cars.length; i++) if (cars[i]!.x + cars[i]!.halfWidth > this.watched) return true;
    return false;
  }

  /** Whole laps between the site and a place near it. */
  private lap(o: Standing, s: number): number {
    const { length } = this.track!;
    return Math.round((s - o.site.box.s) / length) * length;
  }

  private within(o: Standing, s: number, behind: number, ahead: number): boolean {
    const along = o.site.box.s + this.lap(o, s) - s;
    return along > -behind - o.halfLength && along < ahead + o.halfLength;
  }

  /** Fills `near` with what is around the cars, the player's first, who looks furthest. */
  gather(cars: readonly Body[]): readonly Standing[] {
    const { all, near, solid } = this;
    // Written over and cut short, not emptied: an emptied list is allocated anew.
    let found = 0;
    let parts = 0;
    for (let i = 0; i < all.length; i++) {
      const o = all[i]!;
      for (let j = 0; j < cars.length; j++) {
        const { s } = cars[j]!;
        if (!this.within(o, s, j === 0 ? 150 : 40, j === 0 ? 900 : 260)) continue;
        const lap = this.lap(o, s);
        o.s = o.site.box.s + lap;
        near[found++] = o;
        for (let k = 0; k < o.parts.length; k++) {
          const part = o.parts[k]!;
          part.s = part.box.s + lap;
          solid[parts++] = part;
        }
        break;
      }
    }
    near.length = found;
    solid.length = parts;
    return near;
  }

  /** Whether something stands within a few metres of a place. */
  stands(s: number, x: number): boolean {
    return this.all.some((o) => Math.abs(o.site.box.s + this.lap(o, s) - s) < o.halfLength + 4 && Math.abs(o.site.box.x - x) < o.halfWidth + 1);
  }

  /** Contact of a car with whatever stands where it is; the car gives way. */
  hit(car: Body): Contact | null {
    const { near } = this;
    for (let i = 0; i < near.length; i++) {
      const o = near[i]!;
      const lap = this.lap(o, car.s);
      if (Math.abs(o.site.box.s + lap - car.s) > o.halfLength + car.halfLength + 2) continue;
      for (let k = 0; k < o.parts.length; k++) {
        const part = o.parts[k]!;
        part.s = part.box.s + lap;
        const hit = collideOn(this.track!, car, part);
        part.settle();
        part.s += lap;
        if (hit) return hit;
      }
    }
    return null;
  }

  /**
   * Knocks over a cone that the car is on, if one still stands for it, and says how it flies off. The car hardly
   * slows, and nothing else happens to it.
   */
  knock(car: Body, knocks: ConeKnocks, time: number): Omit<GameEvents['game:cone'], 'player'> | null {
    const { near } = this;
    const reach = car.halfLength + car.halfWidth + CONE_RADIUS;
    if (car.x + reach < this.coned) return null;
    for (let i = 0; i < near.length; i++) {
      const o = near[i]!;
      const { cones } = o.site;
      if (cones.length === 0) continue;
      const shift = this.lap(o, car.s);
      if (Math.abs(o.site.box.s + shift - car.s) > o.halfLength + reach) continue;
      const lap = Math.round(shift / this.track!.length);
      const sin = Math.sin(car.yaw);
      const cos = Math.cos(car.yaw);
      for (let k = 0; k < cones.length; k++) {
        const cone = cones[k]!;
        const ds = cone.s + shift - car.s;
        if (Math.abs(ds) > reach) continue;
        const dx = cone.x - car.x;
        const ahead = ds * cos - dx * sin;
        const right = ds * sin + dx * cos;
        if (Math.abs(ahead) > car.halfLength + CONE_RADIUS || Math.abs(right) > car.halfWidth + CONE_RADIUS || !knocks.standing(cone.id, lap)) continue;
        const speed = Math.abs(car.speed);
        const seed = Math.round(car.speed * 64);
        // Away from the middle of the car, ahead of it, and up far enough to be over it or beside it when it gets there.
        const side = Math.abs(right) > 0.1 ? Math.sign(right) : cone.id % 2 ? 1 : -1;
        const aside = side * (1 + 0.08 * speed) * (0.8 + 0.6 * scatter(cone.id, seed));
        const vs = car.speed * (1.08 + 0.17 * scatter(seed, cone.id)) + aside * sin;
        const vx = car.vx + aside * cos;
        const vy = Math.min(7.5, 0.8 + 0.11 * speed) * (0.65 + 0.65 * scatter(cone.id + lap, seed + 1));
        knocks.add(cone.id, lap, time, vs, vx, vy);
        car.speed -= Math.sign(car.speed) * Math.min(CONE_DRAG_MOST, speed * CONE_DRAG);
        return { cone: cone.id, lap, vs, vx, vy, s: cone.s + shift, x: cone.x, impact: speed };
      }
    }
    return null;
  }
}
