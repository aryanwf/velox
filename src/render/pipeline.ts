import {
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
import { withAllShown } from './allShown';
import { layerMask, stageFeatures, type Stage } from '../core/stages';
import type { MapEnvironment } from '../core/environment';
import type { Trials } from '../core/trials';
import type { FrameInfo, GameContext, PassTimer } from '../core/types';
import { ANTIALIAS_FRAGMENT } from './antialias';
import { Bloom, BLOOM_TIGHT, BLOOM_WIDE } from './bloom';
import { distinctSizes, DrawnPart, scaledSize, type Size } from './drawnSize';
import type { RoadUniforms } from './surfaces';
import { GRADES, withLook } from './grades';
import { STAGE_LOOKS, type StageLook } from './looks';
import type { MapShadows } from './mapShadows';
import { LENS_DROPS, LensDrops } from './lensDrops';
import { MotionBlur, noiseTime } from './motionBlur';
import { Occlusion } from './occlusion';
import { FULLSCREEN_VERTEX, OUTPUT_FRAGMENT } from './postShaders';
import type { Particles } from './particles';
import { timed } from './passTimes';
import type { StandIns } from './standIns';
import { UPSCALE_FRAGMENT } from './upscale';
import type { VehicleBoxes } from './vehicleBoxes';
import { Volumetrics } from './volumetrics';
import { Windscreen } from './windscreen';

/** Horizontal slice of the screen in pixels. */
export interface Slice {
  readonly x: number;
  readonly width: number;
}

const BIAS = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

const NO_LIFT = [0, 0, 0] as const;

const MIRROR_MARGIN = 1.12;

/** Mirror pass, scene, volumetrics, bloom, output. One call draws one stage into one slice of the canvas. */
export class Pipeline {
  /** The part of the buffers that the picture is drawn into, and its size in pixels. */
  private readonly part = new DrawnPart();
  private readonly size = this.part.size;
  private readonly canvas = new Vector2(1, 1);
  private readonly sceneTarget: WebGLRenderTarget;
  private readonly postTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly blurTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  /**
   * A mirror for every size that the resolution can give it, sharpest first: mipmaps and the road's anisotropic reading
   * cannot be held to a part of a buffer. All are small.
   */
  private readonly mirrors = [mirrorTarget()];
  /** The one that fits the resolution. */
  private mirrorTarget = this.mirrors[0]!;
  private mirrorsSent = false;
  private readonly mirrorCamera = new PerspectiveCamera();
  private readonly bloom = new Bloom();
  private readonly quad = new FullScreenQuad();
  private readonly volumetrics: Volumetrics;
  private readonly motionBlur: MotionBlur;
  private readonly lens: LensDrops;
  readonly windscreen: Windscreen;
  private readonly output = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: OUTPUT_FRAGMENT,
    defines: { LENS_DROPS },
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: null },
      tBloom: { value: null },
      uBloom: { value: 0 },
      uToneMap: { value: 1 },
      uExposure: { value: 1 },
      uGrade: { value: 1 },
      uShadows: { value: new Vector3() },
      uHighlights: { value: new Vector3() },
      uSplit: { value: new Vector2() },
      uSaturation: { value: new Vector2() },
      uTone: { value: new Vector3() },
      uLift: { value: new Vector3() },
      uSize: { value: this.size },
      uWipeX: { value: -1 },
      uBoost: { value: 0 },
      uDrops: { value: null as unknown },
      uShare: this.part.share,
      uLast: this.part.last,
      // The bloom's, set where it is made.
      uShareBloom: { value: null as unknown },
      uLastBloom: { value: null as unknown },
    },
  });
  /** The finished picture before edge smoothing. */
  private readonly finalTarget = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly antialias = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: ANTIALIAS_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: this.finalTarget.texture },
      uSize: { value: this.size },
      uShare: this.part.share,
      uLast: this.part.last,
      uTime: { value: 0 },
      uGrain: { value: 0 },
    },
  });
  /** In place of `antialias` where the scene is enlarged and sharpened. Reads the same buffer. */
  private readonly upscale = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: UPSCALE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: this.antialias.uniforms,
  });
  /** The pass that puts the finished picture on the canvas. */
  private last = this.antialias;
  private readonly occlusion: Occlusion;
  looks: (stage: Stage) => StageLook = (stage) => STAGE_LOOKS[stage];
  /** Set on maps that bring their own light. */
  environment: MapEnvironment | null = null;
  private readonly uvToWorld = new Matrix4();
  private readonly forward = new Vector3();
  private readonly target = new Vector3();

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    private readonly road: RoadUniforms,
    boxes: VehicleBoxes,
    private readonly particles: Particles,
    private readonly standIns: StandIns,
  ) {
    this.sceneTarget = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      samples: ctx.quality.msaa,
      depthTexture: new DepthTexture(1, 1, UnsignedIntType),
    });
    this.volumetrics = new Volumetrics(renderer, ctx);
    this.occlusion = new Occlusion(renderer, ctx, boxes);
    this.lens = new LensDrops(ctx);
    this.windscreen = new Windscreen(renderer, ctx);
    this.output.uniforms['uDrops']!.value = this.lens.drops;
    this.output.uniforms['uShareBloom'] = this.bloom.result.share;
    this.output.uniforms['uLastBloom'] = this.bloom.result.last;
    this.motionBlur = new MotionBlur(renderer, ctx, boxes);
    this.showMirror(this.mirrors[0]!);
  }

  private showMirror(mirror: WebGLRenderTarget): void {
    this.ctx.uniforms.uReflectionMap.value = mirror.texture;
    this.road.uReflectionDepth.value = mirror.depthTexture;
  }

  setShadows(shadows: MapShadows): void {
    this.occlusion.useSun(shadows.uniforms);
  }

  /**
   * Size of the picture, the sizes that it has at every step of the resolution (sharpest first), and the size of the
   * canvas that it is enlarged to. With `sharpen` a picture smaller than the canvas is sharpened as it is enlarged.
   */
  resize(drawn: Size, steps: readonly Size[], canvasWidth: number, canvasHeight: number, sharpen: boolean): void {
    // Buffers have the size of the full resolution, so that a step allocates nothing.
    const full = steps[0]!;
    this.canvas.set(canvasWidth, canvasHeight);
    this.last = sharpen && this.enlarges(drawn) ? this.upscale : this.antialias;
    this.part.set(drawn, full, this.sceneTarget, this.postTarget, this.blurTarget, this.finalTarget);
    this.occlusion.setSize(drawn, full);
    this.motionBlur.setSize(drawn, full);
    this.windscreen.setSize(drawn, full);
    const mirror = this.resizeMirrors(drawn, steps);
    this.volumetrics.setSize(drawn, full, mirror, this.mirrors[0]!);
    this.bloom.setSize(drawn, full);
    // three.js leaves the old size in the depth texture. The road reads the mirror's before the mirror is drawn again, which
    // would allocate it too small or too large for good, and the street would lose its reflections.
    for (const { depthTexture, width: w, height: h } of [this.sceneTarget, ...this.mirrors]) Object.assign(depthTexture!.image, { width: w, height: h });
  }

  /** Returns the size of the mirror for `drawn`. Another step only picks another mirror; nothing is allocated for it. */
  private resizeMirrors(drawn: Size, steps: readonly Size[]): Size {
    const { reflectionScale } = this.ctx.quality;
    const sizes = distinctSizes(steps.map((step) => scaledSize(step, reflectionScale)));
    const { mirrors } = this;
    if (sizes.length !== mirrors.length || sizes.some(({ width, height }, i) => width !== mirrors[i]!.width || height !== mirrors[i]!.height)) {
      for (const extra of mirrors.splice(sizes.length)) extra.dispose();
      sizes.forEach(({ width, height }, i) => (mirrors[i] ??= mirrorTarget()).setSize(width, height));
      this.mirrorsSent = false;
      // Until the mirror is drawn again, which maps without one never do, everything reads the first.
      this.mirrorTarget = mirrors[0]!;
      this.showMirror(this.mirrorTarget);
    }
    const size = scaledSize(drawn, reflectionScale);
    this.mirrorTarget = mirrors.find(({ width, height }) => width === size.width && height === size.height)!;
    return size;
  }

  /** Makes every mirror, its mipmaps included, so that none waits for its step. */
  private sendMirrors(): void {
    if (this.mirrorsSent) return;
    this.mirrorsSent = true;
    for (const mirror of this.mirrors) this.renderer.initRenderTarget(mirror);
  }

  /** Call before resize(), which gives the targets their new size. */
  setTrials(trials: Trials): void {
    const { msaa } = this.ctx.quality;
    const samples = trials.has('msaa2') ? Math.min(2, msaa) : msaa;
    if (this.sceneTarget.samples !== samples) {
      this.sceneTarget.samples = samples;
      // Made anew, with the new number of samples, when next drawn into.
      this.sceneTarget.dispose();
    }
  }

  /** Whether the picture on the canvas is sharpened as it is enlarged. */
  get sharpened(): boolean {
    return this.last === this.upscale;
  }

  private enlarges({ width, height }: Size): boolean {
    return width < this.canvas.x || height < this.canvas.y;
  }

  timePasses(timer: PassTimer): void {
    timed(this, 'renderMirror', timer, 'mirror');
    timed(this.occlusion, 'render', timer, 'occlusion');
    timed(this.volumetrics, 'apply', timer, 'haze');
    timed(this.volumetrics, 'addToMirror', timer, 'haze in the mirror');
    timed(this.motionBlur, 'apply', timer, 'motion blur');
    timed(this.particles, 'draw', timer, 'particles');
    timed(this.windscreen, 'apply', timer, 'windscreen');
    timed(this.bloom, 'render', timer, 'bloom');
    // The other passes draw through the same renderer, each into a target of its own.
    timed(this.renderer, 'render', timer, () => (this.renderer.getRenderTarget() === this.sceneTarget ? 'scene' : null));
    timed(this.quad, 'render', timer, () => (this.quad.material === this.output ? 'tone and grade' : this.quad.material === this.last ? 'edge smoothing' : null));
  }

  /** Compiles the materials as they are bound now, for the target the scene is drawn into. */
  compile(): void {
    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.compile(this.ctx.scene, this.ctx.camera);
  }

  /**
   * Draws the whole scene into one pixel, and runs the passes that otherwise wait for the first drive: shapes, pictures,
   * shaders and targets are all made by drawing.
   */
  warm(): void {
    const { renderer, ctx } = this;
    const { scene, camera } = ctx;
    const { mask } = camera.layers;
    camera.layers.enableAll();
    this.sceneTarget.scissorTest = true;
    this.sceneTarget.scissor.set(0, 0, 1, 1);
    renderer.setRenderTarget(this.sceneTarget);
    withAllShown(scene, () => {
      renderer.render(scene, camera);
      if (!this.standIns.apply()) return;
      renderer.render(scene, camera);
      this.standIns.restore();
      this.standIns.sent = true;
    });
    camera.layers.mask = mask;
    this.particles.warm(renderer, camera, this.postTarget);
    this.motionBlur.warm(this.postTarget, this.blurTarget);
    this.windscreen.warm();
    this.warmLastPasses();
  }

  /**
   * A step or a setting may need either of the last passes at any time, so both are built now: by drawing to the canvas,
   * for which a shader is built differently than for a buffer. The picture drawn next covers the pixel.
   */
  private warmLastPasses(): void {
    const { renderer, quad } = this;
    renderer.setRenderTarget(null);
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 1, 1);
    for (const material of [this.antialias, this.upscale]) {
      quad.material = material;
      quad.render(renderer);
    }
    renderer.setScissorTest(false);
  }

  render(stage: Stage, slice: Slice, wipeX: number, frame: FrameInfo, exposure: number): void {
    const { renderer, ctx, size } = this;
    const { scene, camera } = ctx;
    const features = stageFeatures(stage);
    const indoors = ctx.uniforms.uIndoors.value > 0;

    const map = this.environment;
    if (features.volumetrics) this.volumetrics.prepare(this.looks(stage), map);
    if (map) this.occlusion.setShafts(map.sun.shafts, map.sun.direction);
    // Otherwise a mirror for every step would be made on the way, the first time the map's one comes into view.
    if (map?.mirrorAhead) this.sendMirrors();
    // Dry streets mirror nothing, which saves drawing the city twice.
    if (features.reflections && map?.mirrorY !== null && (map || this.looks(stage).reflection > 0)) {
      this.sendMirrors();
      this.renderMirror(stage, map?.mirrorY ?? 0);
    }

    this.sceneTarget.scissorTest = true;
    this.sceneTarget.scissor.set(slice.x, 0, slice.width, size.y);
    camera.layers.mask = layerMask(stage, 'main');
    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(scene, camera);

    let lit = this.sceneTarget;
    const seated = features.volumetrics && !indoors && this.windscreen.inside();
    if (features.volumetrics) {
      this.uvToWorld.multiplyMatrices(BIAS, camera.projectionMatrix).multiply(camera.matrixWorldInverse).invert();
      const occlusion = this.occlusion.render(this.sceneTarget.depthTexture, this.uvToWorld);
      this.volumetrics.apply(this.sceneTarget, occlusion, this.uvToWorld, this.postTarget);
      lit = this.postTarget;
      if (!indoors) {
        this.motionBlur.apply(this.sceneTarget, this.postTarget, this.blurTarget, this.uvToWorld, frame);
        this.particles.draw(renderer, camera, this.sceneTarget.depthTexture, this.postTarget);
        const { value: rain } = ctx.uniforms.uRain;
        if (seated && rain > 0) lit = this.windscreen.apply(this.postTarget.texture, this.sceneTarget.depthTexture, this.uvToWorld, frame, rain);
      }
    }
    const o = this.output.uniforms as Record<string, { value: any }>;
    o['uBloom']!.value = features.bloom ? 1 : 0;
    if (features.bloom) {
      // Clear air at stage 4 keeps the glow tight; haze spreads it.
      const weights = features.volumetrics ? BLOOM_WIDE : BLOOM_TIGHT;
      const left = slice.x / size.x;
      o['tBloom']!.value = this.bloom.render(renderer, lit.texture, left, left + slice.width / size.x, weights);
    }
    o['tColor']!.value = lit.texture;
    o['uToneMap']!.value = features.bloom ? 1 : 0;
    o['uExposure']!.value = exposure;
    o['uGrade']!.value = features.grade ? 1 : 0;
    (o['uLift']!.value as Vector3).fromArray(map ? NO_LIFT : this.looks(stage).lift);
    const grade = withLook(GRADES[map?.grade ?? this.looks(stage).grade], ctx.settings.look);
    (o['uShadows']!.value as Vector3).fromArray(grade.shadows);
    (o['uHighlights']!.value as Vector3).fromArray(grade.highlights);
    (o['uSplit']!.value as Vector2).fromArray(grade.split);
    (o['uSaturation']!.value as Vector2).fromArray(grade.saturation);
    (o['uTone']!.value as Vector3).fromArray(grade.tone);
    o['uBoost']!.value = features.grade && !indoors ? frame.sim.feel.boost : 0;
    o['uWipeX']!.value = wipeX;
    this.lens.update(frame, size.x / size.y, features.grade && !indoors && !seated ? ctx.uniforms.uRain.value : 0);
    this.quad.material = this.output;
    renderer.setRenderTarget(this.finalTarget);
    this.quad.render(renderer);
    const a = this.antialias.uniforms;
    a['uTime']!.value = noiseTime(frame);
    a['uGrain']!.value = features.grade ? grade.tone[3] : 0;
    renderer.setRenderTarget(null);
    const ratio = renderer.getPixelRatio();
    renderer.setScissorTest(true);
    const enlarge = this.canvas.x / size.x / ratio;
    renderer.setScissor(slice.x * enlarge, 0, slice.width * enlarge, this.canvas.y / ratio);
    this.quad.material = this.last;
    this.quad.render(renderer);
    renderer.setScissorTest(false);
  }

  /** `level` is the height of the mirror plane. */
  private renderMirror(stage: Stage, level: number): void {
    const { scene, camera, uniforms } = this.ctx;
    const mirror = this.mirrorCamera;
    this.road.uMirrorLevel.value = level;
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.forward);
    mirror.position.setFromMatrixPosition(camera.matrixWorld);
    this.target.copy(mirror.position).add(this.forward);
    mirror.up.setFromMatrixColumn(camera.matrixWorld, 1);
    mirror.position.y = 2 * level - mirror.position.y;
    this.target.y = 2 * level - this.target.y;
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
    // The haze of the mirror image is worked out for a plane at 0.
    const volumetrics = stageFeatures(stage).volumetrics && !this.environment;
    // The blend that follows builds the mipmaps.
    this.mirrorTarget.texture.generateMipmaps = !volumetrics;
    // Vehicles read the mirror image too, but not while it is being drawn.
    const strength = uniforms.uReflectionStrength.value;
    uniforms.uReflectionStrength.value = 0;
    uniforms.uReflectionMap.value = null;
    this.road.uReflectionDepth.value = null;
    this.standIns.apply();
    this.renderer.render(scene, mirror);
    this.standIns.restore();
    uniforms.uReflectionStrength.value = strength;
    this.showMirror(this.mirrorTarget);
    if (volumetrics) {
      this.mirrorTarget.texture.generateMipmaps = true;
      this.volumetrics.addToMirror(this.mirrorTarget, this.road.uReflectionInverse.value, mirror.position);
    }
  }
}

function mirrorTarget(): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    anisotropy: 16,
    depthTexture: new DepthTexture(1, 1, UnsignedIntType),
  });
}
