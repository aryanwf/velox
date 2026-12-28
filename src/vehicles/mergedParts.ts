import { BufferAttribute, BufferGeometry, Mesh, type InterleavedBufferAttribute } from 'three';
import { dentRanges, type DentRanges } from './damage';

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
  const { size, lists, from, to, whole } = layout(parts);
  // As small as it can be, so that the whole takes no more of the graphics card than the parts did.
  const index = count > 0xffff ? new Uint32Array(size) : new Uint16Array(size);
  let base = 0;
  parts.forEach((part, i) => {
    for (const list of lists) {
      for (const which of [0, 2] as const) {
        const [start, length] = [from[i]![list][which], from[i]![list][which + 1]!];
        for (let k = 0; k < length; k++) index[to[i]![list][which] + k] = part.index!.getX(start + k) + base;
      }
    }
    base += part.getAttribute('position').count;
  });
  out.setIndex(new BufferAttribute(index, 1));
  if (parts.some((part) => part.userData['dents'])) out.userData['dents'] = whole[0];
  if (parts.some((part) => part.userData['light'])) out.userData['light'] = whole[1];
  out.setDrawRange(0, whole[0][1]);
  return out;
}

/** The model's triangles and the light ones, each as they are and split for dents. */
type Lists = readonly [model: DentRanges, light: DentRanges];

/**
 * Where the triangles of every part go in the one index: the models' of all of them first, then the split, the light and
 * the light split ones, as far as any part has them. A part without one kind lends another to that place.
 */
function layout(parts: readonly BufferGeometry[]) {
  const from: Lists[] = parts.map((part) => [dentRanges(part), (part.userData['light'] as DentRanges | undefined) ?? dentRanges(part)]);
  const dented = parts.some((part) => part.userData['dents']);
  const lit = parts.some((part) => part.userData['light']);
  type Places = [number, number, number, number];
  const to = from.map(([model, light]): [Places, Places] => [[0, model[1], 0, model[3]], [0, light[1], 0, light[3]]]);
  const whole: [Places, Places] = [[0, 0, 0, 0], [0, 0, 0, 0]];
  let size = 0;
  const lists: readonly (0 | 1)[] = lit ? [0, 1] : [0];
  for (const list of lists) {
    for (const which of dented ? ([0, 2] as const) : ([0] as const)) {
      whole[list][which] = size;
      for (const places of to) {
        places[list][which] = size;
        size += places[list][which + 1]!;
        whole[list][which + 1]! += places[list][which + 1]!;
      }
    }
    if (dented) continue;
    // Nothing is split: the split ranges are the same ones.
    for (const places of [...to, whole]) [places[list][2], places[list][3]] = [places[list][0], places[list][1]];
  }
  return { size, lists, from, to, whole };
}

/** A part drawn by itself from the buffers of the whole: its indices `at` these places, inside the bounds of `own`. */
function within(whole: BufferGeometry, own: BufferGeometry, [model, light]: Lists): BufferGeometry {
  const view = new BufferGeometry();
  for (const [name, attribute] of Object.entries(whole.attributes)) view.setAttribute(name, attribute);
  view.setIndex(whole.index);
  view.setDrawRange(model[0], model[1]);
  if (whole.userData['dents']) view.userData['dents'] = model;
  if (whole.userData['light']) view.userData['light'] = light;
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
    const { to } = layout(shapes);
    picked.forEach((part, i) => {
      const view = within(whole, shapes[i]!, to[i]!);
      this.taken.set(part, [shapes[i]!, view]);
      part.geometry = view;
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
