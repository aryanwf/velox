import { ORIGIN_STEP } from '../core/config';
import type { SurfaceExtension } from '../core/types';
import { around, CITY_NOISE, hazeByHeight, LAMP_LIGHT } from './glsl';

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
export function partExtension(look: 'clay' | 'pbr'): SurfaceExtension {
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
      hazeByHeight(shader);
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
        diffuseColor.rgb *= mix(1.0, 0.4 + partGrime, step(vPartGlow, 0.0) * 0.8);
        `,
      );
      fragment = around(
        fragment,
        'emissivemap_fragment',
        /* glsl */ `
        // The render team multiplies this by the vertex colour.
        totalEmissiveRadiance = vec3(vPartGlow);
        if (vPartGlow <= 0.0) totalEmissiveRadiance = cityLampLight(vNsrStraight, normalize(vPartNormal), distance(vNsrWorld, cameraPosition));`,
      );
      shader.fragmentShader = `${FRAGMENT_HEAD}\n${CITY_NOISE}\n${LAMP_LIGHT}\n${fragment}`;
    },
  };
}
