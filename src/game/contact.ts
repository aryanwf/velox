import { ROAD } from '../core/config';
import type { Relative, Track } from '../core/track';

/** Bollards and lamp posts stand just behind the kerb, where a track does not say otherwise. */
export const BARRIER = ROAD.halfWidth + 0.45;

/** Friction of a barrier. High, because posts and rails catch the bodywork: leaning on a wall must never be a way round a bend. */
const BARRIER_GRIP = 1.3;
/**
 * What a fully soft body is spared in a hit from another car: of the turning the hit gives it, and of the bounce and
 * the friction between the two. Bounce and friction are spared for both, so that nobody gains by it.
 */
const SPARED = { yaw: 0.25, bounce: 0.6, rub: 0.35 } as const;
/** Closing speed from which a soft body counts as hit and not just leant on, m/s. */
const JOLT = 1;
/** Radians off the road's direction from which rotation that brings the nose back is left as it is. */
export const TURNING_BACK = 0.1;

/** A box moving in the plane. + yaw and + yawRate turn the nose left; speed is along the road, vx to the right. */
export interface Body {
  s: number;
  x: number;
  yaw: number;
  speed: number;
  vx: number;
  yawRate: number;
  readonly mass: number;
  readonly inertia: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  /** Lets the suspension feel an impulse, given in the body's own directions, N s. */
  knock?(forward: number, right: number): void;
  /** 0..1: how gently hits from other cars treat it, as the player's. Missing means as hard as they come. */
  readonly soft?: number;
  /** Tells a soft body that another car has hit it. */
  jarred?(): void;
  /** Stands there for good, as a broken-down lorry does: it is no car in traffic, and a hit on it spares nobody. */
  readonly fixed?: boolean;
}

export interface Contact {
  s: number;
  x: number;
  /** Closing speed along the normal, m/s. 0 when the bodies only rub. */
  impact: number;
  /** Sliding speed along the surface, m/s. */
  slide: number;
}

/** Inverse mass felt by a push along (nS, nX) at a point relative to the centre. */
function inverseMass(b: Body, nS: number, nX: number, atS: number, atX: number): number {
  const lever = atX * nS - atS * nX;
  return 1 / b.mass + (lever * lever) / b.inertia;
}

export function push(b: Body, pS: number, pX: number, atS: number, atX: number): void {
  b.speed += pS / b.mass;
  b.vx += pX / b.mass;
  b.yawRate += (atX * pS - atS * pX) / b.inertia;
  const sin = Math.sin(b.yaw);
  const cos = Math.cos(b.yaw);
  b.knock?.(pS * cos - pX * sin, pS * sin + pX * cos);
}

/** A push from another car, which turns a soft body less than the lever would have it. */
function pushSoftly(b: Body, pS: number, pX: number, atS: number, atX: number): void {
  const before = b.yawRate;
  push(b, pS, pX, atS, atX);
  const turn = b.yawRate - before;
  if (Math.sign(turn) * b.yaw > -TURNING_BACK) b.yawRate -= turn * SPARED.yaw * (b.soft ?? 0);
}

/** Harder hits crumple more and bounce less. */
const bounce = (closing: number) => (closing < 1 ? 0 : Math.max(0.08, 0.3 - closing * 0.012));

/** Corners against the barriers on both sides, with friction. The road is one-way, so nothing hits a wall end-on. */
export function hitBarriers(b: Body, barrier?: (s: number, side: -1 | 1) => number): Contact | null {
  const left = barrier ? barrier(b.s, -1) : 0;
  const right = barrier ? barrier(b.s, 1) : 0;
  const side = b.x < (left + right) / 2 ? -1 : 1;
  const limit = barrier ? (side < 0 ? left : right) * side : BARRIER;
  // However it is turned, a car reaches no further than this: most are well clear and need no more.
  if (side * b.x + b.halfLength + b.halfWidth <= limit) return null;
  const sin = Math.sin(b.yaw);
  const cos = Math.cos(b.yaw);
  if (side * b.x + b.halfLength * Math.abs(sin) + b.halfWidth * Math.abs(cos) <= limit) return null;
  const hit: Contact = { s: b.s, x: side * limit, impact: 0, slide: 0 };
  let depth = 0;
  for (const f of [b.halfLength, -b.halfLength]) {
    for (const r of [b.halfWidth, -b.halfWidth]) {
      const atX = r * cos - f * sin;
      const atS = r * sin + f * cos;
      const over = side * (b.x + atX) - limit;
      if (over <= 0) continue;
      const sliding = b.speed + b.yawRate * atX;
      if (over > depth) {
        depth = over;
        hit.s = b.s + atS;
        hit.slide = Math.abs(sliding);
      }
      const closing = side * (b.vx - b.yawRate * atS);
      if (closing <= 0) continue;
      hit.impact = Math.max(hit.impact, closing);
      const normal = ((1 + bounce(closing)) * closing) / inverseMass(b, 0, side, atS, atX);
      const rub = Math.min(BARRIER_GRIP * normal, Math.abs(sliding) / inverseMass(b, 1, 0, atS, atX));
      push(b, -Math.sign(sliding) * rub, -side * normal, atS, atX);
    }
  }
  b.x -= side * depth;
  return hit;
}

/** Overlap of two boxes along one axis; negative when apart. */
function overlap(a: Body, b: Body, nS: number, nX: number): number {
  const reach = (o: Body) => {
    const sin = Math.sin(o.yaw);
    const cos = Math.cos(o.yaw);
    return o.halfLength * Math.abs(cos * nS - sin * nX) + o.halfWidth * Math.abs(sin * nS + cos * nX);
  };
  return reach(a) + reach(b) - Math.abs((a.s - b.s) * nS + (a.x - b.x) * nX);
}

/** Mean of the corners of each box that lie inside the other, weighted by nothing: good enough for one contact point. */
function contactPoint(a: Body, b: Body): [s: number, x: number] {
  let s = 0;
  let x = 0;
  let n = 0;
  for (const [from, into] of [[a, b], [b, a]] as const) {
    const sin = Math.sin(from.yaw);
    const cos = Math.cos(from.yaw);
    const iSin = Math.sin(into.yaw);
    const iCos = Math.cos(into.yaw);
    for (const f of [from.halfLength, -from.halfLength]) {
      for (const r of [from.halfWidth, -from.halfWidth]) {
        const cs = from.s + r * sin + f * cos;
        const cx = from.x + r * cos - f * sin;
        const ds = cs - into.s;
        const dx = cx - into.x;
        if (Math.abs(ds * iCos - dx * iSin) > into.halfLength + 0.05) continue;
        if (Math.abs(ds * iSin + dx * iCos) > into.halfWidth + 0.05) continue;
        s += cs;
        x += cx;
        n++;
      }
    }
  }
  return n > 0 ? [s / n, x / n] : [(a.s + b.s) / 2, (a.x + b.x) / 2];
}

const SEEN: Relative = { ahead: 0, right: 0, turn: 0 };

/**
 * Contact between two cars on a track, where they really are. Along the centre line a metre is longer or shorter than
 * a metre driven, by a fifth in a tight bend, so both are moved into the straight frame of `a` and back.
 */
export function collideOn(track: Track, a: Body, b: Body): Contact | null {
  const far = a.halfLength + b.halfLength + 1.5;
  let along = Math.abs(a.s - b.s);
  if (track.closed) along = Math.abs(along - Math.round(along / track.length) * track.length);
  // On the inside of the tightest bend a metre driven is at most two along the centre line.
  if (along > 2 * far) return null;
  const { ahead, right, turn } = track.relative(a, b, SEEN);
  if (Math.abs(ahead) > far || Math.abs(right) > far) return null;
  const sin = Math.sin(turn);
  const cos = Math.cos(turn);
  const frame = (body: Body, s: number, x: number, yaw: number, speed: number, vx: number): Body => ({
    s, x, yaw, speed, vx,
    yawRate: body.yawRate,
    mass: body.mass,
    inertia: body.inertia,
    halfLength: body.halfLength,
    halfWidth: body.halfWidth,
    // Given in the body's own directions, which are the same in both frames.
    knock: body.knock ? (forward, sideways) => body.knock!(forward, sideways) : undefined,
    soft: body.soft,
    jarred: body.soft ? () => body.jarred?.() : undefined,
    fixed: body.fixed,
  });
  const localA = frame(a, 0, 0, a.yaw, a.speed, a.vx);
  const localB = frame(b, ahead, right, b.yaw - turn, b.speed * cos - b.vx * sin, b.speed * sin + b.vx * cos);
  const hit = collide(localA, localB);
  if (!hit) return null;
  const progress = track.progress(a.s, a.x);
  const from = a.s;
  const side = a.x;
  a.s += localA.s * progress;
  a.x += localA.x;
  a.speed = localA.speed;
  a.vx = localA.vx;
  a.yawRate = localA.yawRate;
  const movedS = localB.s - ahead;
  const movedX = localB.x - right;
  b.s += (movedS * cos + movedX * sin) * track.progress(b.s, b.x);
  b.x += movedX * cos - movedS * sin;
  b.speed = localB.speed * cos + localB.vx * sin;
  b.vx = localB.vx * cos - localB.speed * sin;
  b.yawRate = localB.yawRate;
  return { ...hit, s: from + hit.s * progress, x: side + hit.x };
}

/** Two boxes on a straight road: separates them and exchanges momentum with bounce and friction at the contact point. */
export function collide(a: Body, b: Body): Contact | null {
  const far = a.halfLength + b.halfLength + 1.5;
  if (Math.abs(a.s - b.s) > far || Math.abs(a.x - b.x) > far) return null;
  let depth = Infinity;
  let nS = 0;
  let nX = 0;
  for (const o of [a, b]) {
    const sin = Math.sin(o.yaw);
    const cos = Math.cos(o.yaw);
    for (const [axisS, axisX] of [[cos, -sin], [sin, cos]] as const) {
      const d = overlap(a, b, axisS, axisX);
      if (d <= 0) return null;
      if (d < depth) {
        depth = d;
        // From b towards a.
        const sign = Math.sign((a.s - b.s) * axisS + (a.x - b.x) * axisX) || 1;
        nS = axisS * sign;
        nX = axisX * sign;
      }
    }
  }
  const [s, x] = contactPoint(a, b);
  const aS = s - a.s;
  const aX = x - a.x;
  const bS = s - b.s;
  const bX = x - b.x;
  const vS = a.speed + a.yawRate * aX - b.speed - b.yawRate * bX;
  const vX = a.vx - a.yawRate * aS - b.vx + b.yawRate * bS;
  const closing = -(vS * nS + vX * nX);
  const sliding = vX * nS - vS * nX;
  if (closing > 0) {
    const standing = a.fixed === true || b.fixed === true;
    const soft = standing ? 0 : Math.max(a.soft ?? 0, b.soft ?? 0);
    const spring = bounce(closing) * (1 - SPARED.bounce * soft);
    const normal = ((1 + spring) * closing) / (inverseMass(a, nS, nX, aS, aX) + inverseMass(b, nS, nX, bS, bX));
    const rub = Math.min(0.3 * (1 - SPARED.rub * soft) * normal, Math.abs(sliding) / (inverseMass(a, -nX, nS, aS, aX) + inverseMass(b, -nX, nS, bS, bX))) * -Math.sign(sliding);
    const pS = nS * normal - nX * rub;
    const pX = nX * normal + nS * rub;
    const shove = standing ? push : pushSoftly;
    shove(a, pS, pX, aS, aX);
    shove(b, -pS, -pX, bS, bX);
    if (closing > JOLT && !standing) {
      a.jarred?.();
      b.jarred?.();
    }
  }
  // The impulse has stopped the closing, so what is left can separate over a few steps without a visible jump.
  const apart = Math.min(depth, 0.2);
  const share = b.mass / (a.mass + b.mass);
  a.s += nS * apart * share;
  a.x += nX * apart * share;
  b.s -= nS * apart * (1 - share);
  b.x -= nX * apart * (1 - share);
  return { s, x, impact: Math.max(0, closing), slide: Math.abs(sliding) };
}

