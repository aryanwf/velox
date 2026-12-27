import { ClampToEdgeWrapping, DataTexture, LinearFilter, RepeatWrapping, Vector2 } from 'three';
import { ROAD } from '../core/config';
import { LINE_STEP } from '../core/racingLine';
import type { Track } from '../core/track';
import type { SurfaceExtension } from '../core/types';
import { around, bindZones, CITY_DRY, CITY_NOISE, LAMP_LIGHT } from './glsl';
import { DASH } from './layout';
import { layRubber } from './rubber';
import { ASPHALT_TILE_METRES, ROAD_MASK_TILE_METRES, type SurfaceTextures } from './surfaceTextures';

const f = (n: number) => n.toFixed(4);

/** Length of one stretch of asphalt. Each one shifts and mirrors the damage map, with a tar joint in between. */
const SECTION = 64;

const ROAD_SURFACE = /* glsl */ `
vec2 roadAt = vNsrStraight.xz;
vec2 roadDx = dFdx(roadAt);
vec2 roadDy = dFdy(roadAt);
float roadPixel = max(length(roadDx), length(roadDy));
vec3 roadFine = texture2D(uAsphaltAlbedo, roadAt / ${f(ASPHALT_TILE_METRES)}).rgb;
vec4 roadDetail = texture2D(uAsphaltDetail, roadAt / ${f(ASPHALT_TILE_METRES)});
// The same picture four times larger hides the repeat.
float roadBroad = dot(texture2D(uAsphaltAlbedo, roadAt.yx / 16.0).rgb, vec3(0.333));
float roadStains = cityNoise(vec2(roadAt.x * 0.5, mod(roadAt.y, 1024.0) * 0.125));
vec3 roadColor = roadFine * (0.7 + 5.0 * roadBroad) * mix(0.8, 1.25, roadStains);

// Sections repeat after ${1024} m, so an origin shift changes nothing.
float roadSection = mod(floor(roadAt.y / ${f(SECTION)}), ${f(1024 / SECTION)});
vec2 roadRoll = vec2(cityHash(vec2(roadSection, 1.0)), cityHash(vec2(roadSection, 7.0)));
float roadFlip = roadRoll.x < 0.5 ? -1.0 : 1.0;
vec2 maskScale = vec2(roadFlip, 1.0) / ${f(ROAD_MASK_TILE_METRES)};
vec4 roadMask = textureGrad(uRoadMask, roadAt * maskScale + vec2(0.0, roadRoll.y), roadDx * maskScale, roadDy * maskScale);
float jointAt = abs(fract(roadAt.y / ${f(SECTION)} + 0.5) - 0.5) * ${f(SECTION)};
float roadJoint = smoothstep(0.05 + roadPixel, 0.03, jointAt + 0.02 * cityNoise(vec2(roadAt.x * 4.0, 1.0)));
float roadPatch = smoothstep(0.25, 0.5, roadMask.g);
float roadTar = max(smoothstep(0.6, 0.95, roadMask.g), roadJoint);
float roadOil = roadMask.a;
roadColor = mix(roadColor, roadColor * vec3(0.55, 0.56, 0.6), roadPatch);
roadColor *= 1.0 - 0.75 * roadMask.r;
roadColor *= 1.0 - 0.35 * roadOil;
roadColor = mix(roadColor, vec3(0.008), roadTar * 0.85);
float roadRough = roadDetail.b * mix(1.0, 0.7, roadTar) * (1.0 - 0.2 * roadOil);
// Fine grain turns into a shiny surface with distance; full strength would sparkle in motion.
float roadGrain = 1.0 - smoothstep(0.004, 0.03, roadPixel);
vec2 roadSlope = (roadDetail.rg * 2.0 - 1.0) * (1.0 - 0.6 * roadPatch) * mix(0.15, 0.55, roadGrain);
roadRough = max(roadRough, 0.45);

// Dry asphalt is pale grey: polished where the wheels run, dusty between them and at the kerb.
float roadDry = ${CITY_DRY};
if (roadDry > 0.0) {
  float laneX = abs(roadAt.x - clamp(floor(roadAt.x / ${f(ROAD.laneWidth)} + 0.5), -1.0, 1.0) * ${f(ROAD.laneWidth)});
  float wheelPath = exp(-(laneX - 0.85) * (laneX - 0.85) * 7.0) * (0.7 + 0.6 * cityNoise(vec2(roadAt.x * 1.5, mod(roadAt.y, 1024.0) * 0.0625)));
  float dust = smoothstep(${f(ROAD.halfWidth - 1.1)}, ${f(ROAD.halfWidth - 0.1)}, abs(roadAt.x) + 0.5 * roadStains - 0.25);
  dust = max(dust, 0.35 * smoothstep(1.2, 2.0, laneX) * roadStains);
  // Where puddles dried up they leave a pale rim.
  float dried = texture2D(uPuddleMap, roadAt / 32.0).r;
  float rim = smoothstep(0.05, 0.14, dried) * smoothstep(0.3, 0.16, dried);
  vec3 pale = roadColor * vec3(4.7, 4.55, 4.35) * (1.0 - 0.28 * wheelPath);
  pale = mix(pale, vec3(0.17, 0.155, 0.13), 0.5 * dust + 0.09 * rim);
  roadColor = mix(roadColor, pale, roadDry);
  roadRough = mix(roadRough, clamp(roadRough + 0.18 - 0.14 * wheelPath + 0.1 * dust, 0.6, 1.0), roadDry);
}

// The racing line: two darker, smoother bands of rubber, and skid marks where cars brake.
vec3 raceLine = texture2D(uRaceLine, vec2((uRaceAt.x - roadAt.y) * uRaceAt.y, 0.5)).rgb;
float raceX = roadAt.x - (raceLine.r * 2.0 - 1.0) * ${f(ROAD.halfWidth)};
float raceWander = (cityNoise(vec2(roadAt.y * 0.0625, 9.0)) - 0.5) * 0.7;
float raceTread = abs(abs(raceX + raceWander) - 0.82);
float raceBand = exp(-raceTread * raceTread * 14.0) * 0.75 + exp(-raceX * raceX * 0.35) * 0.45;
raceBand *= raceLine.g * (0.75 + 0.5 * cityNoise(vec2(roadAt.x * 7.0, roadAt.y * 0.125)));
// Each pair of marks has its own place, start and end within 32 m.
float skidRow = floor(roadAt.y / 32.0);
float skidMarks = 0.0;
for (int i = 0; i < 3; i++) {
  vec4 k = cityHash4(vec2(mod(skidRow, 32.0) + float(i) * 37.0, 5.0));
  float along = fract(roadAt.y / 32.0);
  float x = raceX + (k.x - 0.5) * 3.4 + (k.y - 0.5) * 2.2 * along;
  float tyre = abs(abs(x) - 0.8);
  float length_ = 0.3 + 0.6 * k.z;
  float from = k.w * (1.0 - length_);
  skidMarks = max(skidMarks, smoothstep(0.13, 0.09, tyre) * smoothstep(from, from + 0.12, along) * smoothstep(from + length_, from + length_ - 0.03, along));
}
skidMarks *= raceLine.b * (0.55 + 0.45 * cityNoise(vec2(roadAt.x * 30.0, roadAt.y * 0.5)));
// On a dry road nothing hides it, and nothing washes it away.
float raceRubber = clamp(max(raceBand * mix(0.75, 1.7, roadDry), skidMarks * mix(0.85, 1.1, roadDry)), 0.0, mix(0.9, 0.82, roadDry));
// Crumbs of rubber lie beside the line until rain washes them off.
float marbles = roadDry * raceLine.g * exp(-(abs(raceX) - 1.9) * (abs(raceX) - 1.9) * 4.0) * step(0.8, cityHash(floor(vec2(roadAt.x, mod(roadAt.y, 1024.0)) * 28.0))) * roadGrain;
raceRubber = max(raceRubber, 0.75 * marbles);
roadColor = mix(roadColor, mix(vec3(0.007, 0.007, 0.008), vec3(0.016), roadDry), raceRubber);
roadRough = mix(roadRough, 0.42, raceRubber * 0.7);
roadSlope *= 1.0 - 0.5 * raceRubber;

// Worn paint: white dashes, a white edge line and a thin yellow one outside it.
float lineX = abs(roadAt.x);
float dashPhase = mod(-roadAt.y - ${f(DASH.start)}, ${f(DASH.pitch)});
float dashSoft = max(abs(roadDx.y), abs(roadDy.y)) + 0.01;
float acrossSoft = max(abs(roadDx.x), abs(roadDy.x)) + 0.004;
float dash = smoothstep(-dashSoft, dashSoft, dashPhase) * smoothstep(${f(DASH.length)} + dashSoft, ${f(DASH.length)} - dashSoft, dashPhase);
dash *= smoothstep(0.075 + acrossSoft, 0.075 - acrossSoft, abs(lineX - ${f(ROAD.laneWidth / 2)}));
float edgeLine = smoothstep(0.06 + acrossSoft, 0.06 - acrossSoft, abs(lineX - ${f(ROAD.laneWidth * 1.5)}));
float yellowLine = smoothstep(0.04 + acrossSoft, 0.04 - acrossSoft, abs(lineX - ${f(ROAD.laneWidth * 1.5 + 0.24)}));
float roadWater = uWetness * texture2D(uPuddleMap, roadAt / 32.0).r;
float paintLeft = 1.0 - 0.92 * smoothstep(0.08, 0.6, roadMask.b + 0.4 * roadStains - 0.08);
paintLeft *= 1.0 - 0.6 * max(roadMask.r, roadJoint);
paintLeft *= 1.0 - 0.55 * roadWater;
// A lane arrow every 128 m, more worn than the lines.
float arrowAt = mod(-roadAt.y - 44.0, 128.0);
float arrowX = abs(roadAt.x - clamp(floor(roadAt.x / ${f(ROAD.laneWidth)} + 0.5), -1.0, 1.0) * ${f(ROAD.laneWidth)});
float arrowHalf = arrowAt < 3.4 ? 0.09 : 0.42 * (5.4 - arrowAt) / 2.0;
float arrow = step(0.0, arrowAt) * step(arrowAt, 5.4) * smoothstep(arrowHalf + acrossSoft, arrowHalf - acrossSoft, arrowX);
paintLeft *= 1.0 - 0.6 * raceRubber;
float whitePaint = max(max(dash, edgeLine) * paintLeft, arrow * paintLeft * 0.7);
float yellowPaint = yellowLine * paintLeft;
float paintDirt = (0.65 + 6.0 * dot(roadFine, vec3(0.333))) * (1.0 + 0.45 * roadDry);
roadColor = mix(roadColor, vec3(0.34, 0.34, 0.32) * paintDirt, whitePaint);
roadColor = mix(roadColor, vec3(0.32, 0.19, 0.03) * paintDirt, yellowPaint);
roadRough = mix(roadRough, 0.6, max(whitePaint, yellowPaint));

// One manhole in most 32 m stretches, off the wheel tracks.
float coverCell = floor(roadAt.y / 32.0);
vec4 coverRoll = cityHash4(vec2(mod(coverCell, 32.0) + 0.5, 3.0));
vec2 coverCentre = vec2((floor(coverRoll.x * 3.0) - 1.0) * ${f(ROAD.laneWidth)} + (coverRoll.y - 0.5) * 1.6, (coverCell + 0.15 + 0.7 * coverRoll.z) * 32.0);
vec2 coverUv = (roadAt - coverCentre) / 0.8;
float coverRadius = length(coverUv);
float coverMask = step(coverRoll.w, 0.75) * smoothstep(0.49, 0.49 - max(roadPixel * 1.3, 0.01), coverRadius);
if (coverMask > 0.0) {
  vec3 cover = textureGrad(uManholeAlbedo, coverUv + 0.5, roadDx / 0.8, roadDy / 0.8).rgb;
  vec4 coverDetail = textureGrad(uManholeDetail, coverUv + 0.5, roadDx / 0.8, roadDy / 0.8);
  roadColor = mix(roadColor, cover * 0.55, coverMask);
  roadSlope = mix(roadSlope, coverDetail.rg * 2.0 - 1.0, coverMask);
  roadRough = mix(roadRough, coverDetail.b * 0.8, coverMask);
}
// Gully grates in the shoulder, every 16 m on both sides.
vec2 grateAt = vec2(lineX - 6.24, (fract(roadAt.y / 16.0) - 0.5) * 16.0);
float grate = smoothstep(roadPixel, 0.0, max(abs(grateAt.x) - 0.2, abs(grateAt.y) - 0.32));
float grateSlots = mix(0.5, step(0.45, fract(grateAt.y * 12.0)) * step(abs(grateAt.x), 0.16), 1.0 - smoothstep(0.02, 0.06, roadPixel));
roadColor = mix(roadColor, mix(vec3(0.05), vec3(0.002), grateSlots), grate);
// Reflective studs in the gaps between dashes, and red ones along the edge lines.
float studZ = abs(dashPhase - ${f((DASH.length + DASH.pitch) / 2)});
float studFar = distance(vNsrWorld, cameraPosition);
vec2 studSize = vec2(0.045, 0.045) + vec2(acrossSoft, dashSoft) * 0.5;
float studLane = step(abs(lineX - ${f(ROAD.laneWidth / 2)}), studSize.x);
float studEdge = step(abs(lineX - ${f(ROAD.laneWidth * 1.5 - 0.22)}), studSize.x);
// Wider when they get smaller than a pixel, and dimmer by the same amount, so they do not flicker.
float stud = step(studZ, studSize.y) * (0.045 * 0.045) / (studSize.x * studSize.y);
vec3 roadGlow = (studLane * vec3(1.0, 0.93, 0.78) + studEdge * vec3(1.0, 0.16, 0.06)) * stud * uNight * 5.0 * exp(-studFar / 45.0);
roadColor = mix(roadColor, vec3(0.3), stud * (studLane + studEdge));
// Standing water covers the grain.
roadSlope *= 1.0 - 0.85 * roadWater;
diffuseColor.rgb = roadColor;
`;

/** The racing line for the shader: offset, rubber and skids along one lap. */
export function createRaceLine(track: Track) {
  const { offset, rubber, skids } = layRubber(track);
  const data = new Uint8Array(offset.length * 4);
  const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
  offset.forEach((x, i) => data.set([byte(x / ROAD.halfWidth / 2 + 0.5), byte(rubber[i]!), byte(skids[i]!), 255], i * 4));
  const texture = new DataTexture(data, offset.length, 1);
  texture.wrapS = track.closed ? RepeatWrapping : ClampToEdgeWrapping;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  const at = new Vector2(0, 1 / track.length);
  return {
    uniforms: { uRaceLine: { value: texture }, uRaceAt: { value: at } },
    /** Call when the origin moves: keeps the numbers small on long drives. */
    update(originS: number): void {
      // Half a step more, because a texel is centred on its value.
      at.x = track.wrap(originS) + LINE_STEP / 2;
    },
  };
}

export function roadExtension(textures: SurfaceTextures, line: ReturnType<typeof createRaceLine>): SurfaceExtension {
  return {
    key: 'city-road',
    patch(shader) {
      bindZones(shader);
      Object.assign(shader.uniforms, line.uniforms, {
        uAsphaltAlbedo: { value: textures.asphaltAlbedo },
        uAsphaltDetail: { value: textures.asphaltDetail },
        uRoadMask: { value: textures.roadMask },
        uManholeAlbedo: { value: textures.manholeAlbedo },
        uManholeDetail: { value: textures.manholeDetail },
      });
      let fragment = around(shader.fragmentShader, 'map_fragment', ROAD_SURFACE);
      fragment = around(fragment, 'roughnessmap_fragment', '');
      fragment = around(fragment, 'metalnessmap_fragment', 'roughnessFactor *= mix(roadRough, 1.0, nsrPuddle * uWetness);');
      fragment = around(
        fragment,
        'normal_fragment_maps',
        '',
        'normal = normalize((viewMatrix * vec4(nsrAlongRoad(vec3(roadSlope.x, 1.0, roadSlope.y)), 0.0)).xyz);',
      );
      fragment = around(
        fragment,
        'emissivemap_fragment',
        `totalEmissiveRadiance += roadGlow + diffuseColor.rgb
          * cityLampLight(vNsrStraight, normalize(vec3(roadSlope.x, 1.0, roadSlope.y)), distance(vNsrWorld, cameraPosition));`,
      );
      shader.fragmentShader = /* glsl */ `
        uniform float uNight;
        uniform sampler2D uAsphaltAlbedo;
        uniform sampler2D uAsphaltDetail;
        uniform sampler2D uRoadMask;
        uniform sampler2D uRaceLine;
        uniform vec2 uRaceAt;
        uniform sampler2D uManholeAlbedo;
        uniform sampler2D uManholeDetail;
        ${CITY_NOISE}
        ${LAMP_LIGHT}
        ${fragment}`;
    },
  };
}
