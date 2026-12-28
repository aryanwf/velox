import { Box3, Frustum, Matrix4, Sphere, type Camera, type InstancedMesh } from 'three';
import { PATH_SAMPLES, type RoadSpace } from './space';
import { drawnOffset, TRACK_STEP } from './track';

/** Metres between the places at which the road is looked at. */
const STEP = 4;
/** Places kept, enough for 4 km of road. */
const KEPT = 1024;
/** Numbers per place: centre x, y, z, the direction to the right x, z, rise per metre to the right, curvature. */
const EACH = 7;

/**
 * A box on the straight street, as content is built, around things that stand or lie along the road. Where it is drawn
 * is worked out once, on the map: the picture only moves and turns the map as a whole about the player.
 */
export class StreetBox {
  private x0 = Infinity;
  private x1 = -Infinity;
  private y0 = Infinity;
  private y1 = -Infinity;
  private z0 = Infinity;
  private z1 = -Infinity;
  /** How far anything may reach from the point that it is turned about, when the road turns it as a whole. */
  private turned = 0;
  /** The box on the map. */
  readonly drawn = new Box3();
  laid = false;

  clear(): void {
    this.x0 = this.y0 = this.z0 = Infinity;
    this.x1 = this.y1 = this.z1 = -Infinity;
    this.turned = 0;
    this.laid = false;
  }

  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, turned: number): void {
    this.x0 = Math.min(this.x0, x0);
    this.y0 = Math.min(this.y0, y0);
    this.z0 = Math.min(this.z0, z0);
    this.x1 = Math.max(this.x1, x1);
    this.y1 = Math.max(this.y1, y1);
    this.z1 = Math.max(this.z1, z1);
    this.turned = Math.max(this.turned, turned);
    this.laid = false;
  }

  /** Lays the box along the road, generously. `base` is the distance along the road at which its z is 0. */
  lay(view: RoadView, base: number): void {
    const { x0, x1, y0, y1 } = this;
    const { samples } = view;
    let left = Infinity;
    let right = -Infinity;
    let low = Infinity;
    let high = -Infinity;
    let far = Infinity;
    let near = -Infinity;
    view.guessed = false;
    const last = Math.ceil((base - this.z0) / STEP);
    for (let k = Math.floor((base - this.z1) / STEP); k <= last; k++) {
      const o = view.sample(k);
      const rise = samples[o + 5]!;
      for (let side = 0; side < 2; side++) {
        const x = side === 0 ? x0 : x1;
        const out = drawnOffset(x, samples[o + 6]!);
        const px = samples[o]! + out * samples[o + 3]!;
        const pz = samples[o + 2]! + out * samples[o + 4]!;
        left = Math.min(left, px);
        right = Math.max(right, px);
        far = Math.min(far, pz);
        near = Math.max(near, pz);
        // A leaning road stops leaning some way out, so the height there may be that of the middle.
        low = Math.min(low, samples[o + 1]! + Math.min(0, rise * x));
        high = Math.max(high, samples[o + 1]! + Math.max(0, rise * x));
      }
    }
    // More than the road bows out between two places on the outside of a bend of 13 m, the tightest a track may have.
    const round = this.turned + 2 + 0.015 * Math.max(Math.abs(x0), Math.abs(x1));
    this.drawn.min.set(left - round, low + y0 - 1, far - round);
    this.drawn.max.set(right + round, high + y1 + 1, near + round);
    // Laid again next time if the road was not all known.
    this.laid = !view.guessed;
  }
}

/** What a camera can see of things along the road, which the vertex shader bends away from where they are built. */
export class RoadView {
  readonly samples = new Float64Array(KEPT * EACH);
  /** Set when a sample() lay outside the stretch of road that RoadSpace holds, which goes on straight from its ends. */
  guessed = false;
  private readonly of = new Float64Array(KEPT).fill(Number.NaN);
  private readonly frustum = new Frustum();
  private readonly onMap = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly fromMap = new Matrix4();
  private readonly shift = new Matrix4();
  private readonly ball = new Sphere();
  private readonly point = { x: 0, y: 0, z: 0 };
  /** What the frustum in use was made from: the two matrices of the camera, the road, and which of the two it is. */
  private readonly made = new Float64Array(35);

  constructor(private readonly space: RoadSpace) {}

  /**
   * Whether the frustum has to be made anew: the meshes of a pass all ask with the same camera, and working it out for
   * each would cost time and leave garbage behind.
   */
  private changed(camera: Camera, onMap: number): boolean {
    const { made, space } = this;
    const projection = camera.projectionMatrix.elements;
    const view = camera.matrixWorldInverse.elements;
    let same = made[32] === space.pivotZ && made[33] === space.originS && made[34] === onMap;
    for (let i = 0; same && i < 16; i++) same = made[i] === projection[i] && made[16 + i] === view[i];
    if (same) return false;
    for (let i = 0; i < 16; i++) {
      made[i] = projection[i]!;
      made[16 + i] = view[i]!;
    }
    made[32] = space.pivotZ;
    made[33] = space.originS;
    made[34] = onMap;
    return true;
  }

  /** Call with the camera of a pass before seesAround(). */
  look(camera: Camera): void {
    if (!this.changed(camera, 0)) return;
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth);
  }

  /** Call with the camera of a pass before sees(): the same view, of the map. */
  lookOnMap(camera: Camera): void {
    if (!this.changed(camera, 1)) return;
    const { space, matrix, fromMap, shift } = this;
    // As RoadSpace.follow() moves the map so that the player is at pivotZ, heading along -z.
    fromMap.makeRotationY(space.heading).multiply(shift.makeTranslation(-space.x, -space.height, -space.z));
    fromMap.premultiply(shift.makeTranslation(0, 0, space.pivotZ));
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(fromMap);
    this.onMap.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
  }

  sees(box: StreetBox, base: number): boolean {
    if (!box.laid) box.lay(this, base);
    return this.onMap.intersectsBox(box.drawn);
  }

  /** Whether anything within `radius` of a point of the straight street may be seen, where that point is drawn. */
  seesAround(x: number, y: number, z: number, radius: number): boolean {
    const { point, ball } = this;
    point.x = x;
    point.y = y;
    point.z = z;
    this.space.place(point);
    ball.center.set(point.x, point.y, point.z);
    ball.radius = radius;
    return this.frustum.intersectsSphere(ball);
  }

  /** Where in `samples` the road is on the map at k * STEP metres along it. It does not move, so it is kept, if known. */
  sample(k: number): number {
    const i = ((k % KEPT) + KEPT) % KEPT;
    const o = i * EACH;
    if (this.of[i] === k) return o;
    const { space, point, samples } = this;
    const sin = Math.sin(space.heading);
    const cos = Math.cos(space.heading);
    const z = space.toZ(k * STEP);
    const at = (space.pathZ - z) / TRACK_STEP;
    const known = at >= 0 && at <= PATH_SAMPLES - 1;
    this.of[i] = known ? k : Number.NaN;
    if (!known) this.guessed = true;
    point.x = point.y = 0;
    point.z = z;
    const heading = space.place(point) + space.heading;
    const height = point.y;
    const ahead = point.z - space.pivotZ;
    samples[o] = space.x + point.x * cos - ahead * sin;
    samples[o + 1] = space.height + height;
    samples[o + 2] = space.z + point.x * sin + ahead * cos;
    samples[o + 3] = Math.cos(heading);
    samples[o + 4] = Math.sin(heading);
    point.x = 1;
    point.y = 0;
    point.z = z;
    space.place(point);
    samples[o + 5] = point.y - height;
    samples[o + 6] = space.track.curvature(k * STEP);
    return o;
  }
}

/**
 * Draws an instanced mesh only up to the last instance that the camera of a pass can see, and puts the count back after
 * it, so nothing is sent to the graphics card again. `seen` returns how many of the first `count` to draw.
 */
export function drawUpToSeen(mesh: InstancedMesh, seen: (camera: Camera, count: number) => number): void {
  let all = 0;
  const cut = (camera: Camera): void => {
    all = mesh.count;
    // Set while everything is drawn to send it to the graphics card.
    if (!mesh.userData['whole']) mesh.count = seen(camera, all);
  };
  const restore = (): void => {
    mesh.count = all;
  };
  mesh.onBeforeRender = (_renderer, _scene, camera) => cut(camera);
  mesh.onBeforeShadow = (_renderer, _object, _camera, shadowCamera) => cut(shadowCamera);
  mesh.onAfterRender = mesh.onAfterShadow = restore;
}

/**
 * For cars, which are few and move: each is looked at by itself. `radius` is more than any of them reaches from the
 * point its matrix puts it at.
 */
export function drawCarsInView(mesh: InstancedMesh, view: RoadView, radius: number): void {
  drawUpToSeen(mesh, (camera, count) => {
    view.look(camera);
    const at = mesh.instanceMatrix.array;
    let n = count;
    while (n > 0 && !view.seesAround(at[n * 16 - 4]!, at[n * 16 - 3]!, at[n * 16 - 2]!, radius)) n--;
    return n;
  });
}
