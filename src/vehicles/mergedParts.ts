import { BufferAttribute, BufferGeometry, Mesh, type InterleavedBufferAttribute } from 'three';

/**
 * One geometry with those of `parts` one after another, value for value, so that the picture stays as it is. Null if they
 * do not all have the same attributes.
 */
export function joined(parts: readonly BufferGeometry[]): BufferGeometry | null {
  const names = Object.keys(parts[0]!.attributes);
  if (parts.some((part) => !part.index || Object.keys(part.attributes).length !== names.length)) return null;
  const out = new BufferGeometry();
  const count = parts.reduce((sum, part) => sum + part.getAttribute('position').count, 0);
  for (const name of names) {
    const first = parts[0]!.getAttribute(name) as BufferAttribute | undefined;
    if (!first || parts.some((part) => {
      const other = part.getAttribute(name) as BufferAttribute | undefined;
      return !other || other.itemSize !== first.itemSize || other.normalized !== first.normalized || other.array.constructor !== first.array.constructor;
    })) return null;
    const { itemSize } = first;
    const array = new (first.array.constructor as new (length: number) => Float32Array)(count * itemSize);
    let at = 0;
    for (const part of parts) {
      const from = part.getAttribute(name) as BufferAttribute | InterleavedBufferAttribute;
      const interleaved = 'data' in from;
      const source = from.array;
      const stride = interleaved ? from.data.stride : itemSize;
      const offset = interleaved ? from.offset : 0;
      for (let i = 0; i < from.count; i++) for (let k = 0; k < itemSize; k++) array[at++] = source[i * stride + offset + k]!;
    }
    out.setAttribute(name, new BufferAttribute(array, itemSize, first.normalized));
  }
  const indices = parts.reduce((sum, part) => sum + part.index!.count, 0);
  // As small as it can be, so that the whole takes no more of the graphics card than the parts did.
  const index = count > 0xffff ? new Uint32Array(indices) : new Uint16Array(indices);
  let at = 0;
  let base = 0;
  for (const part of parts) {
    const from = part.index!;
    for (let i = 0; i < from.count; i++) index[at++] = from.getX(i) + base;
    base += part.getAttribute('position').count;
  }
  out.setIndex(new BufferAttribute(index, 1));
  return out;
}

/** A part drawn by itself from the buffers of the whole: the indices from `start`, inside the bounds of `own`. */
function within(whole: BufferGeometry, own: BufferGeometry, start: number): BufferGeometry {
  const view = new BufferGeometry();
  for (const [name, attribute] of Object.entries(whole.attributes)) view.setAttribute(name, attribute);
  view.setIndex(whole.index);
  view.setDrawRange(start, own.index!.count);
  if (!own.boundingSphere) own.computeBoundingSphere();
  if (!own.boundingBox) own.computeBoundingBox();
  view.boundingSphere = own.boundingSphere!.clone();
  view.boundingBox = own.boundingBox!.clone();
  return view;
}

/**
 * No points, but the attributes of `like`. three.js builds shaders for every mesh of the scene, hidden ones too, and for
 * one without normals it would build another kind, which nothing ever draws.
 */
function blank(like: BufferGeometry): BufferGeometry {
  const out = new BufferGeometry();
  for (const [name, attribute] of Object.entries(like.attributes)) {
    const { array, itemSize, normalized } = attribute as BufferAttribute;
    out.setAttribute(name, new BufferAttribute(new (array.constructor as new (length: number) => Float32Array)(0), itemSize, normalized));
  }
  return out;
}

const isLoose = (part: Mesh): boolean => part.userData['loose'] === true;

/**
 * Parts of one car that hang on the same node and are drawn with the same material and layer: one draw for all of them
 * while they rest. A part with `userData.loose` set is drawn apart from the others, and so are they, from the same
 * buffers, so that nothing goes to the graphics card when it comes off.
 */
export class MergedParts {
  readonly mesh: Mesh;
  private readonly own: readonly BufferGeometry[];
  private drawn: readonly Mesh[] = [];

  constructor(
    private readonly parts: readonly Mesh[],
    /** Whether one of them can come loose. */
    private readonly splits: boolean,
    /** Merged geometries by the ones they are made of, so that both wheels of an axle use one. */
    private readonly made: Map<string, BufferGeometry>,
  ) {
    const [first] = parts;
    this.mesh = new Mesh(blank(first!.geometry), first!.material);
    this.mesh.name = `merged-${first!.name}`;
    this.mesh.layers.mask = first!.layers.mask;
    this.mesh.renderOrder = first!.renderOrder;
    this.mesh.visible = false;
    this.mesh.userData['cold'] = true;
    this.own = parts.map((part) => part.geometry);
  }

  /** Gives the parts their own shapes back. */
  private undo(): void {
    this.mesh.geometry.dispose();
    this.parts.forEach((part, i) => {
      if (part.geometry !== this.own[i]) part.geometry.dispose();
      part.geometry = this.own[i]!;
    });
    this.drawn = [];
    this.mesh.visible = false;
    this.mesh.userData['cold'] = true;
  }

  /**
   * Merges those of the parts that are `chosen`, in the order in which they would be drawn. Call whenever the choice
   * changes, once the shapes are final.
   */
  fit(chosen: (part: Mesh) => boolean): void {
    this.undo();
    const picked = this.parts.filter(chosen).sort((a, b) => a.id - b.id);
    for (const part of this.parts) {
      part.visible = chosen(part);
      part.userData['cold'] = !part.visible;
    }
    // The shapes as they were given: refining for dents changes them in place before the first merge.
    const shapes = picked.map((part) => part.geometry);
    if (picked.length < 2) return;
    const key = shapes.map((shape) => shape.id).join();
    const whole = (!this.splits && this.made.get(key)) || joined(shapes);
    if (!whole) return;
    if (!this.splits) this.made.set(key, whole);
    this.mesh.geometry = whole;
    this.drawn = picked;
    let start = 0;
    picked.forEach((part, i) => {
      if (this.splits) part.geometry = within(whole, shapes[i]!, start);
      start += shapes[i]!.index!.count;
      part.visible = false;
      // Those that can come loose go to the graphics card with the rest, the others never.
      part.userData['cold'] = !this.splits;
    });
    this.mesh.userData['cold'] = false;
    this.rest();
  }

  /** Call every frame, after the loose parts have been placed. */
  rest(): void {
    if (this.drawn.length === 0) return;
    const apart = this.splits && this.drawn.some(isLoose);
    this.mesh.visible = !apart;
    for (let i = 0; i < this.drawn.length; i++) this.drawn[i]!.visible = apart;
  }
}
