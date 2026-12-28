import { fenceAt, shoulderSites, type ShoulderSite } from '../core/motorway';
import type { Track } from '../core/track';
import { collideOn, type Body, type Contact } from './contact';

/** How much speed scraping along the cones takes with it, per m/s that a car is pushed back. */
const SCRAPE = 0.4;

/** Metres short of the nearest thing from which a car counts as near the shoulder. */
const STRAY = 0.8;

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

  constructor(readonly site: ShoulderSite) {
    this.halfLength = site.box.halfLength;
    this.halfWidth = site.box.halfWidth;
    this.settle();
  }

  settle(): void {
    this.s = this.site.box.s;
    this.x = this.site.box.x;
    this.yaw = this.speed = this.vx = this.yawRate = 0;
  }
}

/** A works zone is solid as a whole: its cones are a wall that leads cars back to the lanes. */
function hitFence(car: Body, { site }: Standing, lap: number): Contact | null {
  const s = car.s - lap;
  const sin = Math.abs(Math.sin(car.yaw));
  const cos = Math.abs(Math.cos(car.yaw));
  const long = cos * car.halfLength + sin * car.halfWidth;
  // The nearer end of the car counts where the line runs at an angle.
  const rear = fenceAt(site, s - long);
  const front = fenceAt(site, s + long);
  const limit = Math.min(rear, front, fenceAt(site, s));
  const over = car.x + cos * car.halfWidth + sin * car.halfLength - limit;
  if (!(over > 0)) return null;
  /** Metres that the line moves in per metre along it. */
  const slope = limit === front ? front - fenceAt(site, s + long - 1) : 0;
  const closing = car.vx - (Number.isFinite(slope) ? slope : 0) * car.speed;
  car.x -= over;
  if (closing <= 0) return { s: car.s, x: limit, impact: 0, slide: Math.abs(car.speed) };
  car.vx -= closing * 1.1;
  car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), closing * SCRAPE);
  car.yawRate += Math.min(0.5, closing * 0.03);
  car.knock?.(-closing * SCRAPE * car.mass, -closing * car.mass);
  return { s: car.s, x: limit, impact: closing, slide: Math.abs(car.speed) };
}

/** What stands on the shoulder of the motorway, for the cars: where it is, and what happens to whoever hits it. */
export class Shoulder {
  private readonly all: readonly Standing[];
  /** What is within reach of the racers, placed on their lap. */
  readonly near: Standing[] = [];
  /** How far right of the centre line a car's side has to be before drivers need to look for what stands there. */
  private readonly watched: number;

  constructor(private readonly track?: Track) {
    this.all = track ? shoulderSites(track).map((site) => new Standing(site)) : [];
    this.watched = Math.min(...this.all.map((o) => o.site.box.x - o.halfWidth)) - STRAY;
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
    const { all, near } = this;
    // Written over and cut short, not emptied: an emptied list is allocated anew.
    let found = 0;
    for (let i = 0; i < all.length; i++) {
      const o = all[i]!;
      for (let j = 0; j < cars.length; j++) {
        const { s } = cars[j]!;
        if (!this.within(o, s, j === 0 ? 150 : 40, j === 0 ? 900 : 260)) continue;
        o.s = o.site.box.s + this.lap(o, s);
        near[found++] = o;
        break;
      }
    }
    near.length = found;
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
      if (o.site.kind === 'works') {
        const hit = hitFence(car, o, lap);
        if (hit) return hit;
        continue;
      }
      o.s = o.site.box.s + lap;
      const hit = collideOn(this.track!, car, o);
      o.x = o.site.box.x;
      o.s = o.site.box.s + lap;
      o.yaw = o.speed = o.vx = o.yawRate = 0;
      if (hit) return hit;
    }
    return null;
  }
}
