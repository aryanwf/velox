import { BufferAttribute, DoubleSide, InstancedBufferGeometry, Mesh, Scene, ShaderMaterial, Vector2, type IUniform, type PerspectiveCamera, type ShaderMaterialParameters, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { withAllShown } from './allShown';

/**
 * Rain, splashes and spray. They are drawn after the motion blur, because their streaks already contain their own motion,
 * and test the scene's depth in the shader, which lets them fade out softly where they touch something.
 */
export class Particles {
  private readonly scene = new Scene();
  private readonly tSceneDepth: IUniform<Texture | null> = { value: null };
  private readonly uNearFar: IUniform<Vector2> = { value: new Vector2() };

  constructor(private readonly uResolution: IUniform<Vector2>) {}

  /** The fragment shader may call softness(metres): 0 behind the scene, 1 once that far in front of it. */
  add(name: string, order: number, geometry: InstancedBufferGeometry, options: ShaderMaterialParameters): ShaderMaterial {
    const { tSceneDepth, uNearFar, uResolution } = this;
    const material = new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: DoubleSide,
      ...options,
      uniforms: { ...options.uniforms, tSceneDepth, uNearFar, uResolution },
      fragmentShader: SOFTNESS + options.fragmentShader,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    this.scene.add(mesh);
    return material;
  }

  /** As draw(), but of every effect, including those that are not there at the moment. */
  warm(renderer: WebGLRenderer, camera: PerspectiveCamera, target: WebGLRenderTarget): void {
    withAllShown(this.scene, () => this.draw(renderer, camera, null, target));
  }

  draw(renderer: WebGLRenderer, camera: PerspectiveCamera, depth: Texture | null, target: WebGLRenderTarget): void {
    this.tSceneDepth.value = depth;
    this.uNearFar.value.set(camera.near, camera.far);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, camera);
    renderer.autoClear = autoClear;
  }
}

const SOFTNESS = /* glsl */ `
uniform sampler2D tSceneDepth;
uniform vec2 uNearFar;
float softness(float metres) {
  // By pixel, not by share of the picture: the depth buffer may be larger than what is drawn.
  float d = texelFetch(tSceneDepth, ivec2(gl_FragCoord.xy), 0).r;
  vec2 z = uNearFar.x * uNearFar.y / (uNearFar.y - vec2(d, gl_FragCoord.z) * (uNearFar.y - uNearFar.x));
  return clamp((z.x - z.y) / metres, 0.0, 1.0);
}
`;

/** Quad corners: x across -1..1, y along 0..1. */
export function quadGeometry(): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}
