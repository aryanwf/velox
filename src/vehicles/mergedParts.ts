import { BufferAttribute, BufferGeometry, Mesh, type InterleavedBufferAttribute } from 'three';
import { dentRanges, showDents, type DentRanges } from './damage';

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
  // With a split part, the triangles of all models come first and then those of all split ones: see showDents().
  const ranges = parts.map(dentRanges);
  const dented = parts.some((part) => part.userData['dents']);
  const whole = ranges.reduce((sum, [, n]) => sum + n, 0);
  const split = dented ? ranges.reduce((sum, [, , , n]) => sum + n, 0) : 0;
  // As small as it can be, so that the whole takes no more of the graphics card than the parts did.
  const index = count > 0xffff ? new Uint32Array(whole + split) : new Uint16Array(whole + split);
  let at = 0;
  for (const which of dented ? [0, 2] : [0]) {
    let base = 0;
    parts.forEach((part, i) => {
      const from = part.index!;
      const start = ranges[i]![which]!;
      const end = start + ranges[i]![which + 1]!;
      for (let k = start; k < end; k++) index[at++] = from.getX(k) + base;
      base += part.getAttribute('position').count;
    });
  }
  out.setIndex(new BufferAttribute(index, 1));
  if (dented) {
    out.userData['dents'] = [0, whole, whole, split] satisfies DentRanges;
    showDents(out, true);
  }
  return out;
}

/** A part drawn by itself from the buffers of the whole: its indices `at` these places, inside the bounds of `own`. */
function within(whole: BufferGeometry, own: BufferGeometry, at: DentRanges): BufferGeometry {
  const view = new BufferGeometry();
  for (const [name, attribute] of Object.entries(whole.attributes)) view.setAttribute(name, attribute);
  view.setIndex(whole.index);
  view.setDrawRange(at[0], at[1]);
  if (whole.userData['dents']) {
    view.userData['dents'] = at;
    showDents(view, true);
  }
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
  /** Parts that draw from the buffers of the whole: their own shape, and the view that stands in for it. */
  private readonly taken = new Map<Mesh, readonly [own: BufferGeometry, view: BufferGeometry]>();
  private drawn: readonly Mesh[] = [];
  /** The parts and shapes the whole is made of. */
  private of = '';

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
  }

  /** The shape a part was given, which may have changed since the last merge. */
  private shapeOf(part: Mesh): BufferGeometry {
    const [own, view] = this.taken.get(part) ?? [];
    return own && part.geometry === view ? own : part.geometry;
  }

  /** Gives the parts their own shapes back. */
  private undo(): void {
    this.mesh.geometry.dispose();
    for (const [part, [own, view]] of this.taken) {
      view.dispose();
      if (part.geometry === view) part.geometry = own;
    }
    this.taken.clear();
    this.drawn = [];
    this.mesh.visible = false;
    this.mesh.userData['cold'] = true;
  }

  private join(picked: readonly Mesh[]): void {
    this.undo();
    if (picked.length < 2) return;
    // Read now: refining for dents changes the shapes in place, and another choice of wheels replaces them.
    const shapes = picked.map((part) => part.geometry);
    const key = shapes.map((shape) => shape.id).join();
    const whole = (!this.splits && this.made.get(key)) || joined(shapes);
    if (!whole) return;
    if (!this.splits) this.made.set(key, whole);
    this.mesh.geometry = whole;
    this.mesh.userData['cold'] = false;
    this.drawn = picked;
    if (!this.splits) return;
    const ranges = shapes.map(dentRanges);
    let start = 0;
    // Where the split triangles of the first part begin; unused if none is split.
    let split = ranges.reduce((sum, [, n]) => sum + n, 0);
    picked.forEach((part, i) => {
      const [, n, , m] = ranges[i]!;
      const view = within(whole, shapes[i]!, [start, n, split, m]);
      this.taken.set(part, [shapes[i]!, view]);
      part.geometry = view;
      start += n;
      split += m;
    });
  }

  /**
   * Merges those of the parts that are `chosen`, in the order in which they would be drawn. Call whenever the choice
   * changes, once the shapes are final. Choosing the same again sends nothing to the graphics card.
   */
  fit(chosen: (part: Mesh) => boolean): void {
    const picked = this.parts.filter(chosen).sort((a, b) => a.id - b.id);
    const of = picked.map((part) => `${part.id}:${this.shapeOf(part).id}`).join();
    if (of !== this.of) {
      this.of = of;
      this.join(picked);
    }
    for (const part of this.parts) {
      const merged = this.drawn.includes(part);
      part.visible = !merged && chosen(part);
      // Those that can come loose go to the graphics card with the rest, the others never.
      part.userData['cold'] = !chosen(part) || (merged && !this.splits);
    }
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
