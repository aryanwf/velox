import { ROAD } from '../core/config';
import type { SurfaceExtension } from '../core/types';
import { around, CITY_NOISE, LAMP_LIGHT } from './glsl';
import { DASH } from './layout';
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
vec2 roadSlope = (roadDetail.rg * 2.0 - 1.0) * (1.0 - 0.6 * roadPatch);

// Worn paint: white dashes, a white edge line and a thin yellow one outside it.
float lineX = abs(roadAt.x);
float dashPhase = mod(-roadAt.y - ${f(DASH.start)}, ${f(DASH.pitch)});
float dashSoft = max(abs(roadDx.y), abs(roadDy.y)) + 0.01;
float acrossSoft = max(abs(roadDx.x), abs(roadDy.x)) + 0.004;
float dash = smoothstep(-dashSoft, dashSoft, dashPhase) * smoothstep(${f(DASH.length)} + dashSoft, ${f(DASH.length)} - dashSoft, dashPhase);
dash *= smoothstep(0.075 + acrossSoft, 0.075 - acrossSoft, abs(lineX - ${f(ROAD.laneWidth / 2)}));
float edgeLine = smoothstep(0.06 + acrossSoft, 0.06 - acrossSoft, abs(lineX - ${f(ROAD.laneWidth * 1.5)}));
float yellowLine = smoothstep(0.04 + acrossSoft, 0.04 - acrossSoft, abs(lineX - ${f(ROAD.laneWidth * 1.5 + 0.24)}));
float paintLeft = 1.0 - 0.85 * smoothstep(0.15, 0.75, roadMask.b + 0.35 * roadStains - 0.1);
paintLeft *= 1.0 - 0.6 * max(roadMask.r, roadJoint);
float whitePaint = max(dash, edgeLine) * paintLeft;
float yellowPaint = yellowLine * paintLeft;
float paintDirt = 0.65 + 6.0 * dot(roadFine, vec3(0.333));
roadColor = mix(roadColor, vec3(0.42, 0.42, 0.4) * paintDirt, whitePaint);
roadColor = mix(roadColor, vec3(0.4, 0.24, 0.035) * paintDirt, yellowPaint);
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
// Standing water covers the grain.
roadSlope *= 1.0 - 0.85 * uWetness * texture2D(uPuddleMap, roadAt / 32.0).r;
diffuseColor.rgb = roadColor;
`;

export function roadExtension(textures: SurfaceTextures): SurfaceExtension {
  return {
    key: 'city-road',
    patch(shader) {
      Object.assign(shader.uniforms, {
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
        'normal = normalize((viewMatrix * vec4(roadSlope.x, 1.0, roadSlope.y, 0.0)).xyz);',
      );
      fragment = around(
        fragment,
        'emissivemap_fragment',
        `totalEmissiveRadiance += diffuseColor.rgb
          * cityLampLight(vNsrStraight, normalize(vec3(roadSlope.x, 1.0, roadSlope.y)), distance(vNsrWorld, cameraPosition));`,
      );
      shader.fragmentShader = /* glsl */ `
        uniform float uNight;
        uniform sampler2D uAsphaltAlbedo;
        uniform sampler2D uAsphaltDetail;
        uniform sampler2D uRoadMask;
        uniform sampler2D uManholeAlbedo;
        uniform sampler2D uManholeDetail;
        ${CITY_NOISE}
        ${LAMP_LIGHT}
        ${fragment}`;
    },
  };
}
