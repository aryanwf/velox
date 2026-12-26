import {
  Color,
  DepthTexture,
  HalfFloatType,
  LinearMipmapLinearFilter,
  Matrix4,
  PerspectiveCamera,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { LightEmitter } from '../core/lights';
import { layerMask, stageFeatures, type Stage } from '../core/stages';
import type { GameContext } from '../core/types';
import { Bloom, BLOOM_TIGHT, BLOOM_WIDE } from './bloom';
import { selectFaded, type PooledLight } from './lightPool';
import type { RoadUniforms } from './surfaces';
import { FULLSCREEN_VERTEX, MAX_VOLUME_LIGHTS, OUTPUT_FRAGMENT, VOLUME_FRAGMENT } from './postShaders';

/** Horizontal slice of the screen in pixels. */
export interface Slice {
  readonly x: number;
  readonly width: number;
}

const BIAS = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

const MIRROR_MARGIN = 1.12;

/** Mirror pass, scene, volumetrics, bloom, output. One call draws one stage into one slice of the canvas. */
export class Pipeline {
  private readonly size = new Vector2(1, 1);
  private readonly sceneTarget: WebGLRenderTarget;
  private readonly postTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly mirrorTarget = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    anisotropy: 16,
    depthTexture: new DepthTexture(1, 1, UnsignedIntType),
  });
  private readonly mirrorCamera = new PerspectiveCamera();
  private readonly bloom = new Bloom();
  private readonly quad = new FullScreenQuad();
  private readonly volume = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: VOLUME_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      tDepth: { value: null },
      uInvViewProj: { value: new Matrix4() },
      uCamera: { value: new Vector3() },
      uCount: { value: 0 },
      uLightPos: { value: Array.from({ length: MAX_VOLUME_LIGHTS }, () => new Vector3()) },
      uLightColor: { value: Array.from({ length: MAX_VOLUME_LIGHTS }, () => new Color()) },
      uDensity: { value: 0 },
    },
  });
  private readonly output = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: OUTPUT_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: null },
      tBloom: { value: null },
      uBloom: { value: 0 },
      uToneMap: { value: 1 },
      uExposure: { value: 1 },
      uGrade: { value: 1 },
      uTime: { value: 0 },
      uSize: { value: this.size },
      uWipeX: { value: -1 },
    },
  });
  private readonly candidates: LightEmitter[] = [];
  private readonly selected: PooledLight[] = [];
  private readonly forward = new Vector3();
  private readonly target = new Vector3();

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    private readonly road: RoadUniforms,
  ) {
    this.sceneTarget = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      samples: ctx.quality.msaa,
      depthTexture: new DepthTexture(1, 1, UnsignedIntType),
    });
    ctx.uniforms.uReflectionMap.value = this.mirrorTarget.texture;
    road.uReflectionDepth.value = this.mirrorTarget.depthTexture;
  }

  resize(width: number, height: number): void {
    this.size.set(width, height);
    this.sceneTarget.setSize(width, height);
    this.postTarget.setSize(width, height);
    const scale = this.ctx.quality.reflectionScale;
    this.mirrorTarget.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    this.bloom.setSize(width, height);
  }

  /** Compiles the materials as they are bound now, for the target the scene is drawn into. */
  compile(): void {
    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.compile(this.ctx.scene, this.ctx.camera);
  }

  render(stage: Stage, slice: Slice, wipeX: number, time: number, exposure: number): void {
    const { renderer, ctx, size } = this;
    const { scene, camera } = ctx;
    const features = stageFeatures(stage);

    if (features.reflections) this.renderMirror(stage);

    this.sceneTarget.scissorTest = true;
    this.sceneTarget.scissor.set(slice.x, 0, slice.width, size.y);
    camera.layers.mask = layerMask(stage, 'main');
    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(scene, camera);

    const v = this.volume.uniforms as Record<string, { value: any }>;
    v['tScene']!.value = this.sceneTarget.texture;
    v['tDepth']!.value = this.sceneTarget.depthTexture;
    v['uDensity']!.value = features.volumetrics ? 0.00012 : 0;
    if (features.volumetrics) this.updateVolumeLights(v);
    this.drawQuad(this.volume, this.postTarget);

    const o = this.output.uniforms as Record<string, { value: any }>;
    o['uBloom']!.value = features.bloom ? 1 : 0;
    if (features.bloom) {
      // Clear air at stage 4 keeps the glow tight; haze spreads it.
      const weights = features.volumetrics ? BLOOM_WIDE : BLOOM_TIGHT;
      const left = slice.x / size.x;
      o['tBloom']!.value = this.bloom.render(renderer, this.postTarget.texture, left, left + slice.width / size.x, weights);
    }
    o['tColor']!.value = this.postTarget.texture;
    o['uToneMap']!.value = features.bloom ? 1 : 0;
    o['uExposure']!.value = exposure;
    o['uGrade']!.value = features.grade ? 1 : 0;
    o['uTime']!.value = time;
    o['uWipeX']!.value = wipeX;
    renderer.setRenderTarget(null);
    const ratio = renderer.getPixelRatio();
    renderer.setScissorTest(true);
    renderer.setScissor(slice.x / ratio, 0, slice.width / ratio, size.y / ratio);
    this.quad.material = this.output;
    this.quad.render(renderer);
    renderer.setScissorTest(false);
  }

  private drawQuad(material: ShaderMaterial, target: WebGLRenderTarget): void {
    this.renderer.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(this.renderer);
  }

  private renderMirror(stage: Stage): void {
    const { scene, camera, uniforms } = this.ctx;
    const mirror = this.mirrorCamera;
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.forward);
    mirror.position.setFromMatrixPosition(camera.matrixWorld);
    this.target.copy(mirror.position).add(this.forward);
    mirror.up.setFromMatrixColumn(camera.matrixWorld, 1);
    mirror.position.y *= -1;
    this.target.y *= -1;
    mirror.up.y *= -1;
    mirror.lookAt(this.target);
    mirror.near = camera.near;
    mirror.far = camera.far;
    // Waves near the edge of the screen look past it, so the mirror sees a little more than the camera.
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrix.elements[0]! /= MIRROR_MARGIN;
    mirror.projectionMatrix.elements[5]! /= MIRROR_MARGIN;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    mirror.updateMatrixWorld();
    mirror.layers.mask = layerMask(stage, 'mirror');
    uniforms.uReflectionMatrix.value
      .copy(BIAS)
      .multiply(mirror.projectionMatrix)
      .multiply(mirror.matrixWorldInverse);
    this.road.uReflectionInverse.value.copy(uniforms.uReflectionMatrix.value).invert();
    this.renderer.setRenderTarget(this.mirrorTarget);
    this.renderer.render(scene, mirror);
  }

  private updateVolumeLights(v: Record<string, { value: any }>): void {
    const { camera, lights, quality, space } = this.ctx;
    const max = Math.min(MAX_VOLUME_LIGHTS, quality.maxVolumetricLights);
    selectFaded(lights, camera.position, max, this.candidates, this.selected, true);
    v['uCount']!.value = this.selected.length;
    this.selected.forEach(({ emitter: e, weight }, i) => {
      const position = (v['uLightPos']!.value[i] as Vector3).copy(e.position);
      position.x += space.bendX(position.z);
      (v['uLightColor']!.value[i] as Color).copy(e.color).multiplyScalar(e.intensity * e.volumetric * weight);
    });
    (v['uCamera']!.value as Vector3).copy(camera.position);
    (v['uInvViewProj']!.value as Matrix4).multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
  }
}
