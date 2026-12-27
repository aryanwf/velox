import type { SurfaceExtension } from '../../core/types';

/**
 * The paint of the lighthouse and of the keeper's house. Worked out per pixel from the place on the model, so the
 * spiral is clean from right beside it as well as from across the lake, without a texture.
 *
 * The first mask channel says what a surface is (tools/blender/snow/identity.py): 1 the painted tower, 0.75 boarded
 * walls, 0.5 a lit pane.
 */
const PAINT = /* glsl */ `
float paintRough = -1.0;
vec3 paintLight = vec3(0.0);
{
  float h = vSpot.y;
  // Fine grain goes before it is smaller than a pixel.
  float close_ = smoothstep(0.10, 0.02, fwidth(vSpot.x) + fwidth(vSpot.y) + fwidth(vSpot.z));
  if (vZone > 0.9) {
    vec2 around = normalize(vSpot.xz);
    float d = cos(atan(vSpot.z, vSpot.x) + h * 0.5) - 0.62;
    float soft = 0.75 * fwidth(d) + 0.0005;
    vec3 paint = mix(vec3(0.007, 0.088, 0.102), vec3(0.76, 0.71, 0.60), smoothstep(-soft, soft, d));
    float streak = nsrNoise(vec2(around.x * 13.0 + around.y * 9.0, h * 0.35));
    float blotch = nsrNoise(vec2(around.x * 4.0 + around.y * 2.7 + 9.0, h * 1.1));
    float grain = mix(0.5, nsrNoise(vec2(around.x * 40.0 + around.y * 31.0, h * 14.0)), close_);
    paint *= mix(0.74, 1.10, streak) * mix(0.93, 1.05, grain);
    // Rows of stone under the paint.
    float row = abs(fract(h / 0.62) - 0.5) * 0.62;
    paint *= 1.0 - 0.28 * close_ * smoothstep(0.022, 0.0, row);
    // Flaked paint, rust that ran down from the gallery, dirt above the footing.
    paint = mix(paint, vec3(0.21, 0.20, 0.19), 0.7 * smoothstep(0.66, 0.74, blotch * 0.62 + grain * 0.38));
    paint = mix(paint, vec3(0.16, 0.065, 0.028), 0.55 * smoothstep(13.5, 18.0, h) * smoothstep(0.58, 0.85, streak));
    paint *= mix(0.72, 1.0, smoothstep(3.0, 5.5, h + 1.5 * blotch));
    // Snow and frost blown against the windward side.
    float wind = dot(around, vec2(-0.62, 0.78));
    float frost = smoothstep(0.42, 0.95, wind * 0.72 + (blotch - 0.5) * 0.8 + (grain - 0.5) * 0.35 + 0.12);
    diffuseColor.rgb = mix(paint, vec3(0.80, 0.84, 0.90), 0.82 * frost);
    paintRough = mix(0.72, 0.92, frost);
  } else if (vZone > 0.65) {
    // Overlapping boards, each with a tone of its own and a shadow under its edge.
    float board = h / 0.17;
    float edge = fwidth(board);
    float along = vSpot.x + vSpot.z;
    float tone = nsrNoise(vec2(floor(board) * 7.3 + 0.5, floor(along * 0.45 + floor(board) * 0.37) + 0.5));
    float under = mix(0.42, 1.0, smoothstep(0.0, 0.14 + edge, fract(board)));
    vec3 paint = vec3(0.70, 0.655, 0.55) * mix(0.80, 1.08, tone) * mix(0.88, under, smoothstep(0.9, 0.3, edge));
    float worn = nsrNoise(vec2(along * 2.1 + 4.0, h * 1.6));
    paint = mix(paint, vec3(0.20, 0.165, 0.13), 0.55 * smoothstep(0.62, 0.86, worn));
    float drift = smoothstep(0.55, 0.0, h - 2.15 - 0.7 * nsrNoise(vec2(along * 1.3, 3.0)));
    diffuseColor.rgb = mix(paint, vec3(0.82, 0.86, 0.92), drift);
    paintRough = 0.85;
  } else if (vZone > 0.4) {
    diffuseColor.rgb = vec3(0.05, 0.035, 0.02);
    // Lamplight in a room: brighter low down, behind uneven glass. The lantern on top burns stronger.
    float room = mix(0.75, 1.15, nsrNoise(vSpot.xy * 2.3 + vSpot.z));
    paintLight = vec3(1.0, 0.56, 0.21) * uLamp * (h > 19.0 ? 1.7 : room);
    paintRough = 0.12;
  }
}
`;

/** `lamp` is how bright the windows are: lit in the dusk already, and more so at night. */
export function landmarkExtension(prop: SurfaceExtension, lamp: number): SurfaceExtension {
  return {
    key: 'snow-landmark',
    // The windows are lit before the street lamps would be.
    ownLights: true,
    patch(shader) {
      prop.patch(shader);
      shader.uniforms['uLamp'] = { value: lamp };
      shader.vertexShader = `varying vec3 vSpot;\nvarying float vZone;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;\nvZone = _mask.r;')}`;
      shader.fragmentShader = `uniform float uLamp;\nvarying vec3 vSpot;\nvarying float vZone;\n${shader.fragmentShader
        .replace('diffuseColor.rgb = vPaint;', `diffuseColor.rgb = vPaint;\n${PAINT}`)
        .replace('roughnessFactor = max(0.2, vKind.x);', 'roughnessFactor = paintRough < 0.0 ? max(0.2, vKind.x) : paintRough;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += paintLight;')}`;
    },
  };
}
