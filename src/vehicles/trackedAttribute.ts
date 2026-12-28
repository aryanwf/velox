import type { BufferAttribute } from 'three';

/**
 * The values of one instanced attribute, of which only what changed goes to the graphics card. Write through this and
 * call send() when the frame is filled.
 *
 * three.js sends an attribute only when its mesh is drawn. So the changed stretch grows from frame to frame, and starts
 * afresh only when three.js reports that the values were sent.
 */
export class TrackedAttribute {
  private readonly values: Float32Array;
  private readonly range = { start: 0, count: 0 };
  private from: number;
  private to = 0;

  constructor(readonly attribute: BufferAttribute) {
    this.values = attribute.array as Float32Array;
    this.from = this.values.length;
    attribute.onUpload(() => {
      this.from = this.values.length;
      this.to = 0;
    });
  }

  set(at: number, value: number): void {
    // As it will be stored, or a value that does not fit would count as changed every time.
    const stored = Math.fround(value);
    if (this.values[at] === stored) return;
    this.values[at] = stored;
    if (at < this.from) this.from = at;
    if (at >= this.to) this.to = at + 1;
  }

  set4(at: number, x: number, y: number, z: number, w: number): void {
    this.set(at, x);
    this.set(at + 1, y);
    this.set(at + 2, z);
    this.set(at + 3, w);
  }

  copy(at: number, values: ArrayLike<number>): void {
    for (let i = 0; i < values.length; i++) this.set(at + i, values[i]!);
  }

  send(): void {
    if (this.to === 0) return;
    this.range.start = this.from;
    this.range.count = this.to - this.from;
    this.attribute.updateRanges[0] = this.range;
    this.attribute.updateRanges.length = 1;
    this.attribute.needsUpdate = true;
  }
}
