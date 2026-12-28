import { ORIGIN_STEP } from '../core/config';
import type { SurfaceExtension } from '../core/types';
import { around, bindZones, bindMaterialLayers, CITY_NOISE, LAMP_LIGHT, MATERIAL_LAYERS } from './glsl';
import { WALL_METALNESS, type SurfaceTextures } from './surfaceTextures';

export const PART_ATTRIBUTES = ['aTint'] as const;

const VERTEX = /* glsl */ `
attribute vec2 kit;
attribute vec4 aTint;
varying float vPartGlow;
varying vec3 vPartNormal;
flat varying float vPartLayer;
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float uNight;
varying float vPartGlow;
varying vec3 vPartNormal;
flat varying float vPartLayer;
`;

/** Shared by every prop: colours and glow come from the vertices, the tint from the instance. */
export function partExtension(look: 'clay' | 'pbr', textures: SurfaceTextures): SurfaceExtension {
  return {
    key: `city-part-${look}`,
    patch(shader) {
      let vertex = around(shader.vertexShader, 'color_vertex', '', 'vColor.rgb *= aTint.rgb;');
      vertex = around(
        vertex,
        'begin_vertex',
        '',
        /* glsl */ `
        vPartGlow = kit.y;
        vPartLayer = aTint.w < 0.0 ? kit.x : aTint.w;
        // Every part is turned about the vertical axis only, so this keeps boxes exact.
        vPartNormal = normalize(mat3(instanceMatrix) * (normal / vec3(
          dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz),
          dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz),
          dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));
        `,
      );
      shader.vertexShader = VERTEX + vertex;
      let fragment = shader.fragmentShader;
      if (look === 'clay') {
        fragment = around(fragment, 'color_fragment', '', 'diffuseColor.rgb = mix(vec3(0.2, 0.22, 0.24), diffuseColor.rgb, 0.35);');
        fragment = around(fragment, 'emissivemap_fragment', 'totalEmissiveRadiance = vec3(vPartGlow);');
        shader.fragmentShader = FRAGMENT_HEAD + fragment;
        return;
      }
      bindMaterialLayers(shader, textures);
      bindZones(shader);
      fragment = around(
        fragment,
        'color_fragment',
        '',
        /* glsl */ `
        vec3 partAt = vNsrStraight;
        // The same pattern before and after an origin shift.
        partAt.z = mod(partAt.z, ${ORIGIN_STEP.toFixed(1)});
        float partU = abs(vPartNormal.x) > 0.6 ? partAt.z : partAt.x;
        float partGrime = cityNoise(vec2(partU * 3.0, partAt.y * 0.16)) * 0.6 + cityNoise(vec2(partU * 9.0, partAt.y * 0.7)) * 0.4;
        // Textures are laid on along the axis the surface faces most.
        vec3 partFacing = abs(vPartNormal);
        bool partSide = partFacing.x > max(partFacing.y, partFacing.z);
        bool partTop = !partSide && partFacing.y > partFacing.z;
        vec2 partBump;
        vec4 partTexture = cityMaterial(floor(vPartLayer + 0.5), partSide ? partAt.zy : partTop ? partAt.xz : partAt.xy, partBump);
        vec3 partSlope = partSide ? vec3(0.0, partBump.y, partBump.x) : partTop ? vec3(partBump.x, 0.0, partBump.y) : vec3(partBump, 0.0);
        float partMatte = step(vPartGlow, 0.0);
        diffuseColor.rgb *= mix(vec3(1.0), partTexture.rgb * (0.55 + 0.75 * partGrime), partMatte);
        `,
      );
      fragment = around(
        fragment,
        'metalnessmap_fragment',
        '',
        'roughnessFactor *= mix(1.0, partTexture.a, partMatte); metalnessFactor = CITY_METAL[int(vPartLayer + 0.5)] * partMatte;',
      );
      fragment = around(
        fragment,
        'normal_fragment_maps',
        '',
        'normal = normalize(normal + (viewMatrix * vec4(nsrAlongRoad(partSlope), 0.0)).xyz * partMatte);',
      );
      fragment = around(
        fragment,
        'emissivemap_fragment',
        /* glsl */ `
        // The render team multiplies this by the vertex colour.
        totalEmissiveRadiance = vec3(vPartGlow);
        if (vPartGlow <= 0.0) totalEmissiveRadiance = cityLampLight(vNsrStraight, normalize(vPartNormal), distance(vNsrWorld, cameraPosition));`,
      );
      shader.fragmentShader = `${FRAGMENT_HEAD}\n${CITY_NOISE}\n${MATERIAL_LAYERS}\n${LAMP_LIGHT}\n${fragment}`;
    },
  };
}

const PLAIN_VERTEX = /* glsl */ `
attribute vec2 kit;
attribute vec4 aTint;
varying float vPartGlow;
varying vec3 vPartNormal;
varying float vPartKeep;
const float METAL[8] = float[](${WALL_METALNESS.map((n) => n.toFixed(3)).join(', ')});
`;

/** Every prop in the pictures of the mirror and the street cube: its colours, its glow and the lamps, no textures. */
export const plainPartExtension: SurfaceExtension = {
  key: 'city-part-plain',
  patch(shader) {
    bindZones(shader);
    let vertex = around(shader.vertexShader, 'color_vertex', '', 'vColor.rgb *= aTint.rgb;');
    vertex = around(
      vertex,
      'begin_vertex',
      '',
      /* glsl */ `
      vPartGlow = kit.y;
      // What grime and metal take from the colour, on average.
      vPartKeep = kit.y > 0.0 ? 1.0 : 0.92 * (1.0 - 0.5 * METAL[int(aTint.w < 0.0 ? kit.x : aTint.w + 0.5)]);
      vPartNormal = normalize(mat3(instanceMatrix) * (normal / vec3(
        dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz),
        dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz),
        dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));
      `,
    );
    shader.vertexShader = PLAIN_VERTEX + vertex;
    let fragment = around(shader.fragmentShader, 'color_fragment', '', 'diffuseColor.rgb *= vPartKeep;');
    fragment = around(
      fragment,
      'emissivemap_fragment',
      /* glsl */ `
      totalEmissiveRadiance = vec3(vPartGlow);
      if (vPartGlow <= 0.0) totalEmissiveRadiance = cityLampLight(vNsrStraight, normalize(vPartNormal), distance(vNsrWorld, cameraPosition));`,
    );
    shader.fragmentShader = `${FRAGMENT_HEAD.replace('flat varying float vPartLayer;', 'varying float vPartKeep;')}\n${LAMP_LIGHT}\n${fragment}`;
  },
};
