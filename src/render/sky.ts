import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry } from 'three';
import { LAYER } from '../core/stages';
import type { GameContext } from '../core/types';
import type { StageLook } from './looks';

/** Gradient dome centred on whichever camera is drawing it. Returns the per-stage colour setter. */
export function createSky(ctx: GameContext): (look: StageLook) => void {
  const top = new Color();
  const horizon = new Color();
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { uTop: { value: top }, uHorizon: { value: horizon } },
    vertexShader: /* glsl */ `
      varying float vHeight;
      void main() {
        vHeight = position.y;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      varying float vHeight;
      void main() {
        gl_FragColor = vec4(mix(uHorizon, uTop, smoothstep(0.0, 0.55, vHeight)), 1.0);
      }
    `,
  });
  const sky = new Mesh(new SphereGeometry(1, 24, 16), material);
  sky.name = 'sky';
  sky.frustumCulled = false;
  sky.renderOrder = 1000;
  sky.layers.set(LAYER.SHARED);
  ctx.scene.add(sky);
  return (look) => {
    top.set(look.skyTop);
    horizon.set(look.skyHorizon);
  };
}
