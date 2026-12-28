import { Vector2, type IUniform, type WebGLRenderTarget } from 'three';
import type { QualityName } from '../core/config';
import { BASE_SCALE, FULL_PIXELS, LEAST_SCALE, SHARP_SCALE } from './quality';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** What the scene is drawn at on a canvas of this size, at `governed` of the full resolution. */
export function drawnSize(canvas: Size, quality: QualityName, capped: boolean, governed: number): Size {
  // Drawing larger than the canvas is only worth it on a small one.
  const spare = Math.max(1, Math.sqrt(FULL_PIXELS[quality] / (canvas.width * canvas.height)));
  const start = Math.min(BASE_SCALE[quality], spare, capped ? SHARP_SCALE : Infinity);
  // A step is a share of where it starts.
  const scale = Math.max(Math.min(start, LEAST_SCALE), start * governed);
  return { width: Math.max(1, Math.round(canvas.width * scale)), height: Math.max(1, Math.round(canvas.height * scale)) };
}

export const scaledSize = ({ width, height }: Size, scale: number): Size => ({
  width: Math.max(1, Math.round(width * scale)),
  height: Math.max(1, Math.round(height * scale)),
});

/** The different sizes among these, in the order given. */
export const distinctSizes = (sizes: readonly Size[]): Size[] =>
  sizes.filter((a, i) => sizes.findIndex((b) => a.width === b.width && a.height === b.height) === i);

/** Share of a pixel, more than the coarsest rounding of a place in a picture that a graphics card may do. */
const NUDGE = 1 / 32;

/**
 * Where the centre of a part's last pixel lies in the buffer, as a 32-bit number of the shader. Where something lies
 * beyond, it is rounded down: rounded to the nearest, it could land past the centre and let some of that in.
 */
function lastCentre(part: number, whole: number): number {
  const centre = (part - 0.5) / whole;
  return part < whole ? Math.fround(centre * (1 - 2 ** -23)) : centre;
}

/**
 * The part of a buffer that is drawn into. A buffer keeps the size of the full resolution, so that lowering it allocates
 * nothing; what lies outside the part is left over from sharper frames and must never be read.
 */
export class DrawnPart {
  readonly size = new Vector2(1, 1);
  /** The part as a share of the buffer, to turn a place in the picture into one in the buffer. */
  readonly share: IUniform<Vector2> = { value: new Vector2(1, 1) };
  /** Centre of the last pixel of the part, in the buffer. Filtering further out would take in what is left over. */
  readonly last: IUniform<Vector2> = { value: new Vector2(1, 1) };
  /**
   * To add to a place in the picture that falls exactly between two pixels of this part, with nearest filtering: after
   * the multiplication by `share` rounding would pick now one, now the other, in bands. Zero at full size, which keeps
   * that picture as it was.
   */
  readonly nudge: IUniform<Vector2> = { value: new Vector2() };

  /** Gives the targets the size `full`, which allocates only when that changes, and lets them draw into `drawn` of it. */
  set(drawn: Size, full: Size, ...targets: readonly WebGLRenderTarget[]): void {
    const { width, height } = drawn;
    this.size.set(width, height);
    this.share.value.set(width / full.width, height / full.height);
    // Nothing lies beyond a part that is the whole buffer, and its picture stays as it was.
    this.last.value.set(lastCentre(width, full.width), lastCentre(height, full.height));
    this.nudge.value.set(width < full.width ? NUDGE / width : 0, height < full.height ? NUDGE / height : 0);
    for (const target of targets) {
      // Sets viewport and scissor to the whole target as well.
      target.setSize(full.width, full.height);
      target.viewport.set(0, 0, width, height);
      target.scissor.set(0, 0, width, height);
      // Also keeps clears and the resolving of samples to the part.
      target.scissorTest = true;
    }
  }
}

/**
 * GLSL for reading a buffer of which only a part is drawn: `inUse<name>(uv)` takes a place in the picture, 0..1, and
 * returns where it is in the buffer. The uniforms `uShare<name>` and `uLast<name>` come from a DrawnPart.
 */
export const drawnGlsl = (name = ''): string => /* glsl */ `
uniform vec2 uShare${name};
uniform vec2 uLast${name};
vec2 inUse${name}(vec2 uv) { return min(uv * uShare${name}, uLast${name}); }
`;
