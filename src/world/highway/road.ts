import type { Texture } from 'three';
import type { SurfaceExtension } from '../../core/types';
import { around, bindHighway, f, lightCode, NOISE, withoutPool, type HighwayUniforms } from './glsl';
import { ASPHALT_MEAN, LINE, REFLECTANCE, type CrossSection } from './section';

export interface RoadTextures {
  readonly asphaltAlbedo: Texture;
  readonly asphaltDetail: Texture;
}

/**
 * aRoad.x is the distance from the solid line next to the median, + towards the outer shoulder, on either carriageway.
 * aRoad.y is the number of lanes open there; it is fractional where a lane opens or closes.
 */
const surface = (c: CrossSection) => /* glsl */ `
vec3 hwP = vNsrStraight;
float s = hwLap(hwP.z);
float lx = vRoad.x;
float lanes = vRoad.y;
float paved = lanes * ${f(c.laneWidth)};
// Footprint of the pixel along and across the road.
float along = max(max(abs(dFdx(hwP.z)), abs(dFdy(hwP.z))), 0.004);
float across = max(max(abs(dFdx(hwP.x)), abs(dFdy(hwP.x))), 0.002);
float pixel = max(along, across);

float lane = clamp(floor(lx / ${f(c.laneWidth)}), -1.0, 4.0);
if (lx > paved) lane = 5.0;
float inLane = lx - (lane + 0.5) * ${f(c.laneWidth)};
float onLane = step(0.0, lx) * step(lx, paved);
float side = hwP.x > ${f(c.median)} ? 0.0 : 20.0;

// Each lane was laid in stretches of its own, some newer than others.
float stretchAt = s + 97.0 * hwHash(vec2(lane, side + 3.0));
float stretch = floor(stretchAt / 211.0);
vec4 age = vec4(hwHash(vec2(lane + side, stretch)), hwHash(vec2(stretch, lane + side + 9.0)), hwHash(vec2(lane + side + 5.0, stretch + 7.0)), 0.0);

vec2 grainUv = vec2(lx, hwP.z) / 4.0;
// Only the stones of the picture: its own stains would repeat every 4 m.
vec3 grain = texture2D(uAsphaltAlbedo, grainUv).rgb;
vec3 stains = textureLod(uAsphaltAlbedo, grainUv, 5.0).rgb;
grain *= textureLod(uAsphaltAlbedo, grainUv, 12.0).rgb / max(stains, vec3(0.004));
vec4 detail = texture2D(uAsphaltDetail, grainUv);
float broad = dot(texture2D(uAsphaltAlbedo, vec2(lx, hwP.z).yx / 16.0).rgb, vec3(0.3333));
float cloud = hwFbm(vec2(lx * 0.22, s * 0.021) + side);
float fine = dot(grain, vec3(0.3333));
vec3 color = mix(vec3(fine), grain, 0.5) * mix(${f(REFLECTANCE.newest / ASPHALT_MEAN)}, ${f(REFLECTANCE.oldest / ASPHALT_MEAN)}, age.x) * mix(0.88, 1.12, cloud) * (0.8 + ${f(0.2 / ASPHALT_MEAN)} * broad);
color *= mix(vec3(1.04, 1.0, 0.94), vec3(0.95, 1.0, 1.07), age.y);
float rough = mix(0.62, 0.86, detail.b);
float bump = 1.0 - 0.5 * age.z;

// Tyres polish and darken two tracks per lane; oil drips between them. The slow lanes carry the trucks.
float heavy = lane < 0.0 || lane > 4.5 ? 0.0 : mix(0.45, 0.8, clamp(lane / 3.0, 0.0, 1.0));
float wander = 0.16 * (hwNoise(vec2(s * 0.013, lane + side)) - 0.5);
float track = (abs(inLane + wander) - 0.92) / 0.33;
track = exp(-track * track) * heavy;
float oil = exp(-pow((inLane + wander) / 0.42, 2.0)) * heavy * smoothstep(0.3, 0.75, hwNoise(vec2(s * 0.045, lane * 7.0 + side)));
color *= 1.0 - 0.42 * track - 0.3 * oil;
rough -= 0.2 * track + 0.1 * oil;
bump *= 1.0 - 0.45 * track;

// Repairs: rectangles of newer asphalt with a sealed edge.
vec2 patchCell = vec2(lane + side, floor(s / 43.0));
vec4 roll = vec4(hwHash(patchCell + 0.5), hwHash(patchCell + 11.0), hwHash(patchCell + 23.0), hwHash(patchCell + 37.0));
vec2 patchHalf = vec2(mix(0.5, 1.72, roll.y), mix(1.2, 9.0, roll.z * roll.z));
vec2 patchAt = vec2(inLane - (roll.w - 0.5) * 2.0 * (1.75 - patchHalf.x), mod(s, 43.0) - mix(10.0, 33.0, roll.w));
vec2 patchIn = patchHalf - abs(patchAt) + 0.05 * (hwNoise(vec2(lx, s) * 2.3) - 0.5);
float repaired = step(roll.x, 0.24) * onLane;
float patched = repaired * smoothstep(-pixel, pixel, min(patchIn.x, patchIn.y));
color = mix(color, color * mix(0.45, 0.7, roll.y), patched);
rough = mix(rough, 0.74, patched);

// Tar: around repairs, along the seam beside each lane line, across at the end of each stretch, and in wandering cracks.
float wobble = 0.035 * (hwNoise(vec2(s * 0.9, lane)) - 0.5);
float tar = repaired * hwBand(min(patchIn.x, patchIn.y), 0.04, pixel);
float seam = lx - floor(lx / ${f(c.laneWidth)} + 0.5) * ${f(c.laneWidth)} - 0.24 + wobble;
tar = max(tar, hwBand(seam, 0.022, across) * step(-0.5, lx) * step(lx, paved + 0.6) * step(0.25, age.z));
float joint = (fract(stretchAt / 211.0 + 0.5) - 0.5) * 211.0 + wobble * 2.0;
tar = max(tar, hwBand(joint, 0.03, along));
float crackAt = abs(hwNoise(vec2(lx * 1.1 + 0.5 * hwNoise(vec2(s * 0.9, lx * 2.0)), s * 0.045) + 60.0) - 0.5);
float crack = smoothstep(0.016, 0.004, crackAt) * smoothstep(0.55, 0.7, hwNoise(vec2(lx * 0.6, s * 0.06) + 31.0)) * smoothstep(0.05, 0.012, across);
tar = max(tar, crack * 0.8);
color = mix(color, vec3(0.012), tar * 0.85);
rough = mix(rough, 0.45, tar * 0.7);

// Lines. Paint wears where tyres cross it.
float wear = hwFbm(vec2(lx * 5.0, s * 1.7));
float laneLine = lx - floor(lx / ${f(c.laneWidth)} + 0.5) * ${f(c.laneWidth)};
float lineIndex = floor(lx / ${f(c.laneWidth)} + 0.5);
float inside = step(0.5, lineIndex) * step(lineIndex * ${f(c.laneWidth)}, paved - 1.0);
float paint = hwBand(laneLine, ${f(LINE.lane / 2)}, across) * hwStripe(s, ${f(c.dashPitch)}, ${f(LINE.dash)}, along) * step(lineIndex, 3.5) * inside;
// The line to a ramp lane is short, wide and close together.
paint = max(paint, hwBand(laneLine, ${f(LINE.edge / 2)}, across) * hwStripe(s, ${f(c.dashPitch / 3)}, 3.0, along) * step(3.5, lineIndex) * inside);
paint = max(paint, hwBand(lx, ${f(LINE.edge / 2)}, across));
// Where a camera measures: a line across our lanes, and short marks in each of them on the way there.
float toCamera = s - uHwCamera;
if (abs(toCamera) < 40.0 && side < 1.0) {
  float marks = hwBand(toCamera, 0.2, along);
  marks += hwStripe(toCamera, 1.5, 0.22, along) * hwBand(inLane, 0.42, across) * step(-13.6, toCamera) * step(toCamera, -0.6);
  paint = max(paint, min(marks, 1.0) * onLane);
}
paint = max(paint, hwBand(lx - paved, ${f(LINE.edge / 2)}, across));
paint *= mix(1.0, smoothstep(0.24, 0.5, wear), 0.75) * (1.0 - 0.5 * tar);
// Milled strip outside the edge line: the warning before the barrier.
float rumble = hwBand(lx - paved - 0.55, 0.17, across) + hwBand(lx + 0.5, 0.12, across);
rumble *= hwStripe(s, 0.6, 0.3, along);
color *= 1.0 - 0.3 * rumble;
color = mix(color, vec3(${f(REFLECTANCE.paint)}) * (0.75 + ${f(0.25 / ASPHALT_MEAN)} * fine), paint);
rough = mix(rough, 0.62, paint);

// Snow blown over the asphalt: it stays on the shoulders and between the wheels, in tongues that lean with the wind.
float gust = hwFbm(vec2(lx * 0.35 + s * 0.05, s * 0.11 - lx * 0.12));
float edge = max(smoothstep(0.35, ${f(c.outerShoulder)}, lx - paved), smoothstep(0.1, ${f(c.innerShoulder)}, -lx));
float quiet = onLane * smoothstep(1.15, 1.8, abs(inLane)) * 0.2;
float dust = smoothstep(0.62, 1.0, gust * 0.75 + edge * 0.62 + quiet + 0.16 * (hwNoise(vec2(lx * 7.0, s * 3.0)) - 0.5) - 0.2 * track);
// Powder on the move, crossing the road in thin snakes.
vec2 windAt = vec2(lx * 0.22 - uTime * 1.9, s * 0.16 + lx * 0.09 + 0.7 * hwNoise(vec2(lx * 0.3 - uTime * 0.8, s * 0.05)));
float snake = smoothstep(0.6, 0.86, hwFbm(windAt * vec2(1.0, 2.2))) * smoothstep(0.35, 0.7, hwNoise(vec2(s * 0.012 - uTime * 0.12, lx * 0.05 - uTime * 0.2)));
float snow = clamp(dust * 0.9 + snake * 0.2, 0.0, 1.0);
color = mix(color, vec3(0.62, 0.66, 0.72), snow);
rough = mix(rough, 0.92, snow);
bump *= 1.0 - 0.7 * snow;

// Loose stones beyond the solid lines, where nobody sweeps: not on the ramps, which are closed.
float grit = max(smoothstep(0.15, 0.4, lx - paved), smoothstep(0.15, 0.4, -lx)) * step(3.5, lanes);
if (grit > 0.0) {
  float clump = hwNoise(vec2(lx * 1.9, s * 0.9));
  vec2 cell = vec2(lx, mod(s, 64.0)) * 9.0;
  float stone = hwHash(floor(cell));
  // Close up single stones, further away their tone.
  float close = 1.0 - smoothstep(0.03, 0.16, pixel);
  vec3 pebble = stone > 0.55 ? vec3(0.55, 0.47, 0.34) * (0.5 + 0.7 * stone) : vec3(0.06, 0.048, 0.034);
  vec3 gravel = mix(vec3(0.3, 0.235, 0.15), pebble, close) * mix(0.7, 1.3, clump);
  float cover = grit * clamp(0.7 + 0.6 * clump - 0.2 * snow, 0.0, 1.0);
  color = mix(color, gravel, cover);
  rough = mix(rough, 0.95, cover);
  bump *= 1.0 - 0.5 * cover;
}

float near = 1.0 - smoothstep(0.006, 0.05, pixel);
vec2 slope = (detail.rg * 2.0 - 1.0) * bump * mix(0.08, 0.5, near) + vec2(0.0, rumble * 0.25 * near);
diffuseColor.rgb = color;
`;

const light = /* glsl */ `
vec3 hwN = normalize(vec3(slope.x, 1.0, slope.y));
vec3 hwV = normalize(nsrStraighten(cameraPosition - vNsrWorld));
vec3 hwGloss = vec3(0.0);
vec3 hwFall = hwLamps(hwP, hwN, hwV, mix(60.0, 12.0, smoothstep(0.45, 0.85, rough)), hwGloss);
vec3 hwBeams = hwCars(hwP);
// Glass beads in the paint send headlights straight back.
totalEmissiveRadiance += diffuseColor.rgb * (hwFall + hwBeams * (1.0 + 2.5 * paint)) * 0.3183;
totalEmissiveRadiance += hwGloss * mix(0.9, 0.12, smoothstep(0.4, 0.85, rough)) * (1.0 - snow);
`;

export function roadExtension(c: CrossSection, uniforms: HighwayUniforms, textures: RoadTextures): SurfaceExtension {
  return {
    key: 'highway-road',
    ownLights: true,
    patch(shader) {
      bindHighway(shader, uniforms);
      shader.uniforms['uAsphaltAlbedo'] = { value: textures.asphaltAlbedo };
      shader.uniforms['uAsphaltDetail'] = { value: textures.asphaltDetail };
      shader.vertexShader = `attribute vec2 aRoad;\nvarying vec2 vRoad;\n${around(shader.vertexShader, 'begin_vertex', 'vRoad = aRoad;')}`;
      let fragment = withoutPool(shader.fragmentShader);
      fragment = around(fragment, 'map_fragment', surface(c));
      fragment = around(fragment, 'metalnessmap_fragment', 'roughnessFactor = rough;');
      fragment = around(fragment, 'normal_fragment_maps', '', 'normal = normalize(mat3(viewMatrix) * nsrAlongRoad(vec3(slope.x, 1.0, slope.y)));');
      fragment = around(fragment, 'emissivemap_fragment', light);
      shader.fragmentShader = `varying vec2 vRoad;\nuniform float uHwCamera;\nuniform sampler2D uAsphaltAlbedo;\nuniform sampler2D uAsphaltDetail;\n${NOISE}\n${lightCode(c)}\n${fragment}`;
    },
  };
}
