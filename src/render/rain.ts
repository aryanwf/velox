import { BufferAttribute, BufferGeometry, LineSegments, ShaderMaterial } from 'three';
import { LAYER } from '../core/stages';
import type { GameContext } from '../core/types';

/** Rain volume around the camera. The z size divides ORIGIN_STEP. */
const BOX = [32, 16, 64] as const;

export function createRain(ctx: GameContext): void {
  const rng = ctx.rng.fork('rain');
  const count = ctx.quality.rainDrops;
  const position = new Float32Array(count * 6);
  const tail = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const p = [rng.range(0, BOX[0]), rng.range(0, BOX[1]), rng.range(0, BOX[2])];
    position.set([...p, ...p], i * 6);
    tail[i * 2 + 1] = rng.range(0.25, 0.6);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('tail', new BufferAttribute(tail, 1));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: ctx.uniforms.uTime, uShelter: ctx.uniforms.uShelter },
    vertexShader: /* glsl */ `
      attribute float tail;
      uniform float uTime;
      uniform vec2 uShelter;
      varying float vAlpha;
      const vec3 BOX = vec3(${BOX.map((v) => v.toFixed(1)).join(', ')});
      void main() {
        vec3 p = position;
        p.y -= mod(uTime * 14.0, BOX.y);
        p = mod(p - cameraPosition, BOX) - BOX * 0.5 + cameraPosition;
        p += vec3(0.04, 1.0, 0.0) * tail;
        vAlpha = smoothstep(32.0, 8.0, distance(p, cameraPosition));
        // No rain under a roof.
        if (p.z > uShelter.x && p.z < uShelter.y) vAlpha = 0.0;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vec3(0.55, 0.62, 0.68), 0.16 * vAlpha);
      }
    `,
  });
  const rain = new LineSegments(geometry, material);
  rain.name = 'rain';
  rain.frustumCulled = false;
  rain.layers.set(LAYER.FX);
  ctx.scene.add(rain);
}
