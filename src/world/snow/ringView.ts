import { BufferAttribute, Matrix4, type BufferGeometry, type Camera, type IUniform, type Mesh } from 'three';

/**
 * Slices of the compass that a ring around the camera is drawn in. Few, and so wide: where two meet, the triangles are
 * no longer drawn in the order of the whole ring, and a pixel right on that line can come out differently.
 */
const SLICES = 60;
/** Spare on each side of a slice, as an angle and as a slope: far more than rounding can move anything. */
const SPARE = 0.005;
/** Corners of a slice, three numbers each. */
const CORNERS = 4;

/**
 * Sorts the triangles of a ring into slices of the compass and holds them twice over, so that any arc of it is one
 * stretch of the index. The ring comes band by band, `columns` quads each, and keeps that order within a slice: nothing
 * writes depth, and only triangles of one column can lie over each other, seen from its middle.
 */
export function bySlice(geometry: BufferGeometry, columns: number): void {
  const from = geometry.index!.array;
  const bands = from.length / (columns * 6);
  const wide = columns / SLICES;
  const to = new Uint16Array(from.length * 2);
  let at = 0;
  for (let slice = 0; slice < SLICES; slice++) {
    for (let j = 0; j < bands; j++) {
      const first = (j * columns + slice * wide) * 6;
      for (let k = 0; k < wide * 6; k++) to[at++] = from[first + k]!;
    }
  }
  to.copyWithin(from.length, 0, from.length);
  geometry.setIndex(new BufferAttribute(to, 1));
  geometry.setDrawRange(0, from.length);
}

/**
 * The directions under which each slice is seen from `eye` above the middle of the ring: four that it lies between.
 * Slices count from -Z towards +X, as the columns of the ring do.
 */
function sliceCorners(geometry: BufferGeometry, eye: number): Float64Array {
  const position = geometry.getAttribute('position');
  const low = new Float64Array(SLICES).fill(Infinity);
  const high = new Float64Array(SLICES).fill(-Infinity);
  const width = (Math.PI * 2) / SLICES;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const slope = (position.getY(i) - eye) / Math.hypot(x, z);
    const turn = (Math.atan2(x, -z) / width + SLICES) % SLICES;
    // A vertex on the line between two slices belongs to both.
    for (const near of [Math.floor(turn + 0.01) % SLICES, Math.floor(turn - 0.01 + SLICES) % SLICES]) {
      low[near] = Math.min(low[near]!, slope);
      high[near] = Math.max(high[near]!, slope);
    }
  }
  const corners = new Float64Array(SLICES * CORNERS * 3);
  let at = 0;
  for (let i = 0; i < SLICES; i++) {
    for (const turn of [i * width - SPARE, (i + 1) * width + SPARE]) {
      for (const slope of [low[i]! - SPARE, high[i]! + SPARE]) {
        corners[at++] = Math.sin(turn);
        corners[at++] = slope;
        corners[at++] = -Math.cos(turn);
      }
    }
  }
  return corners;
}

/**
 * Draws a ring that stands around every camera, `eye` below it, only along the arc that the camera of a pass can see.
 * `heading` is how far the vertex shader turns the ring. The geometry has to come from bySlice(). Still one draw call.
 */
export function drawArcInView(mesh: Mesh, heading: IUniform<number>, eye: number): void {
  const { geometry } = mesh;
  const range = geometry.drawRange;
  const whole = range.count;
  const perSlice = whole / SLICES;
  const corners = sliceCorners(geometry, eye);
  const seen = new Uint8Array(SLICES);
  const clip = new Matrix4();
  const turn = new Matrix4();
  /** Left, right, bottom, top and behind, as directions of the ring before it is turned. */
  const planes = new Float64Array(15);

  const look = (camera: Camera): void => {
    const projection = camera.projectionMatrix.elements;
    // Only for a perspective: there the ring's place does not matter, only the way the camera looks.
    if (projection[11] !== -1) return;
    clip.copy(camera.matrixWorldInverse).setPosition(0, 0, 0).premultiply(camera.projectionMatrix).multiply(turn.makeRotationY(heading.value));
    const e = clip.elements;
    for (let i = 0; i < 3; i++) {
      const x = e[i * 4]!;
      const y = e[i * 4 + 1]!;
      const w = e[i * 4 + 3]!;
      planes[i] = w + x;
      planes[3 + i] = w - x;
      planes[6 + i] = w + y;
      planes[9 + i] = w - y;
      planes[12 + i] = w;
    }
    for (let slice = 0; slice < SLICES; slice++) {
      let inside = 1;
      for (let p = 0; inside && p < 15; p += 3) {
        inside = 0;
        for (let c = slice * CORNERS * 3, end = c + CORNERS * 3; c < end; c += 3) {
          if (planes[p]! * corners[c]! + planes[p + 1]! * corners[c + 1]! + planes[p + 2]! * corners[c + 2]! >= 0) inside = 1;
        }
      }
      seen[slice] = inside;
    }
    // The shortest arc that holds all of them is what the longest run of unseen slices leaves.
    let gap = 0;
    let end = 0;
    for (let k = 0, run = 0; k < SLICES * 2; k++) {
      run = seen[k % SLICES] ? 0 : run + 1;
      if (run > gap && run <= SLICES) {
        gap = run;
        end = k + 1;
      }
    }
    range.start = (end % SLICES) * perSlice;
    range.count = (SLICES - gap) * perSlice;
  };

  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    // Set while everything is drawn to prepare it.
    if (!mesh.userData['whole']) look(camera);
  };
  mesh.onAfterRender = () => {
    range.start = 0;
    range.count = whole;
  };
}
