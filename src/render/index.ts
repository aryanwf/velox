import {
  Color,
  DataTexture,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  PointLight,
  RedFormat,
  RepeatWrapping,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { ROAD } from '../core/config';
import type { LightEmitter } from '../core/lights';
import type { MapEnvironment } from '../core/environment';
import type { UrlParams } from '../core/params';
import { Rng } from '../core/rng';
import type { Stage } from '../core/stages';
import type { FrameInfo, GameContext, RenderModule, SharedUniforms } from '../core/types';
import type { WetnessField } from '../core/wetness';
import type { GroundSampler } from './ground';
import { selectFaded, type PooledLight } from './lightPool';
import { STAGE_LOOKS, type StageLook } from './looks';
import { Particles } from './particles';
import { Pipeline } from './pipeline';
import { QUALITY_PRESETS } from './quality';
import { createRain } from './rain';
import { createSky } from './sky';
import { StreetProbe } from './streetProbe';
import { StageManager } from './stageManager';
import { createSplashes } from './splashes';
import { createSpray } from './spray';
import { createSurfaces, type RoadUniforms, type StreetUniforms, type SunSetup } from './surfaces';
import { createSunUniforms, SunShadows } from './sunShadows';
import { createTyreSmoke } from './tyreSmoke';
import { TyreTracks } from './tyreTracks';
import { VehicleBoxes } from './vehicleBoxes';
import { VehicleLights } from './vehicleLights';
import { createWaveTexture } from './waves';

export { QUALITY_PRESETS };

export function createRender(canvas: HTMLCanvasElement, params: UrlParams, wetness: WetnessField): RenderModule {
  const quality = QUALITY_PRESETS[params.quality];
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  const gl = renderer.getContext();
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(debugInfo ? debugInfo.UNMASKED_RENDERER_WEBGL : gl.RENDERER));

  const puddles = new DataTexture(wetness.data, wetness.size, wetness.size, RedFormat);
  puddles.wrapS = puddles.wrapT = RepeatWrapping;
  puddles.magFilter = LinearFilter;
  puddles.minFilter = LinearMipmapLinearFilter;
  puddles.generateMipmaps = true;
  puddles.anisotropy = 8;
  puddles.needsUpdate = true;

  const uniforms: SharedUniforms = {
    uTime: { value: 0 },
    uBend: { value: 0 },
    uBendZ: { value: 0 },
    uNight: { value: 0 },
    uRain: { value: 0 },
    uRipple: { value: 0 },
    uRoadRoughness: { value: 1 },
    uWetness: { value: 0 },
    uPuddleMap: { value: puddles },
    uTyreTracks: { value: null },
    uReflectionMap: { value: null },
    uReflectionMatrix: { value: new Matrix4() },
    uReflectionStrength: { value: 0 },
    uShelter: { value: new Vector2(1, 0) },
    uEmissiveScale: { value: 1 },
    uIndoors: { value: 0 },
    uResolution: { value: new Vector2(1, 1) },
  };

  const vehicleLights = new VehicleLights();
  const road: RoadUniforms & StreetUniforms = {
    uWaves: { value: createWaveTexture(new Rng(params.seed).fork('waves')) },
    uReflectionDepth: { value: null },
    uReflectionInverse: { value: new Matrix4() },
    uCarPlace: { value: vehicleLights.place },
    uCarShine: { value: vehicleLights.shine },
    uStreetA: { value: null },
    uStreetB: { value: null },
    uStreetPosA: { value: new Vector3() },
    uStreetPosB: { value: new Vector3() },
    uStreetMix: { value: 1 },
    uStreetOn: { value: 0 },
    uStreetGlow: { value: new Color(0) },
  };

  const sunUniforms = createSunUniforms();
  const sunSetup: SunSetup = {
    cascades: 0,
    taps: { low: 5, medium: 8, high: 14, ultra: 20 }[quality.name],
    sunFog: false,
    uFogSun: { value: new Color() },
    uSunDirection: { value: new Vector3(0, 1, 0) },
  };
  const surfaces = createSurfaces(uniforms, road, sunSetup, sunUniforms);
  let shadows: SunShadows | null = null;

  let ctx: GameContext | null = null;
  let pipeline: Pipeline | null = null;
  const stage = new StageManager(params, () => ctx?.bus ?? null);
  const stats = { drawCalls: 0, triangles: 0, textures: 0, programs: 0 };

  const hemi = new HemisphereLight(0xb8c8d8, 0x3a3f48, 1);
  const sun = new DirectionalLight(0xfff0dc, 1);
  sun.position.set(-0.5, 1, 0.8);
  const fog = new FogExp2(0, 0);
  // The pool size never changes: a different light count would recompile every material.
  const pool = Array.from({ length: quality.maxDynamicLights }, () => new PointLight(0xffffff, 0, 1, 2));
  const candidates: LightEmitter[] = [];
  const selected: PooledLight[] = [];
  const boxes = new VehicleBoxes();
  let moveRain: (frame: FrameInfo) => void = () => {};
  let moveSplashes: (frame: FrameInfo) => void = () => {};
  let moveSpray: (frame: FrameInfo) => void = () => {};
  let moveSmoke: (frame: FrameInfo) => void = () => {};
  let tracks: TyreTracks | null = null;
  /** The city: asphalt, and puddles when it is wet. */
  const ground: GroundSampler = (s, x, out) => {
    const wet = uniforms.uWetness.value;
    out.snow = 0;
    out.water = wet * (0.35 + 0.65 * wetness.puddleAt(x, s));
    out.rubber = Math.abs(x) < ROAD.halfWidth ? 1 : 0.5;
    return out;
  };
  let probe: StreetProbe | null = null;
  let warm = false;
  let environment: MapEnvironment | null = null;
  let setSky: (look: StageLook) => void = () => {};

  function applyStage(target: Stage): void {
    const look = STAGE_LOOKS[target];
    setSky(look);
    fog.color.set(look.fogColor);
    fog.density = look.fogDensity;
    hemi.intensity = look.hemi;
    sun.intensity = look.sun;
    uniforms.uEmissiveScale.value = look.emissive;
    uniforms.uWetness.value = look.wetness;
    uniforms.uReflectionStrength.value = look.reflection;
    uniforms.uNight.value = look.night;
    uniforms.uRain.value = look.rain;
    uniforms.uRipple.value = look.ripple;
    uniforms.uRoadRoughness.value = look.roadRoughness;
    road.uStreetGlow.value.setRGB(0.66, 0.54, 0.41).multiplyScalar(Math.min(1, look.haze * 90));
    pool.forEach((light, i) => {
      const e = selected[i];
      light.intensity = e ? e.emitter.intensity * e.weight * look.lamps : 0;
    });
    if (environment) applyEnvironment(environment);
    ctx!.stageMaterials.apply(target);
  }

  /** A map's own light and air, over the looks of the city. Snowfall and mirrorY other than 0 follow in later PRs. */
  function applyEnvironment(env: MapEnvironment): void {
    const { scene } = ctx!;
    const dome = scene.getObjectByName('sky');
    if (dome && env.sky) dome.visible = false;
    scene.environment = env.light;
    scene.environmentIntensity = env.lightIntensity;
    scene.environmentRotation.set(0, env.skyTurn, 0);
    hemi.intensity = env.light ? 0 : env.lightIntensity;
    sun.position.copy(env.sun.direction);
    sun.color.copy(env.sun.color);
    sun.intensity = env.sun.intensity;
    fog.color.copy(env.fog.color);
    fog.density = env.fog.density;
    sunSetup.uFogSun.value.copy(env.fog.sunColor);
    sunSetup.uSunDirection.value.copy(env.sun.direction).normalize();
    // This glow stands for the city's haze.
    road.uStreetGlow.value.setRGB(0, 0, 0);
    uniforms.uNight.value = env.night;
    uniforms.uEmissiveScale.value = env.night;
    uniforms.uWetness.value = env.wetness;
    uniforms.uRain.value = env.precipitation.kind === 'rain' ? env.precipitation.amount : 0;
    uniforms.uRipple.value = uniforms.uRain.value > 0 ? 1 : 0;
    uniforms.uReflectionStrength.value = env.mirrorY === null ? 0 : 1;
    // Lamps and signs go off by day; a car's own lights do not.
    pool.forEach((light, i) => {
      if (selected[i]?.emitter.kind !== 'vehicle') light.intensity *= env.night;
    });
  }

  /** Builds the shaders of the look on screen, including those of objects that are still out of sight. */
  function warmUp(frame: FrameInfo): void {
    warm = true;
    applyStage(stage.current);
    pipeline!.compile();
    pipeline!.render(stage.current, { x: 0, width: 1 }, -1, frame, 1);
  }

  return {
    surfaces,
    uniforms,
    stage,
    gpu,
    stats,

    attach(context) {
      ctx = context;
      ctx.scene.fog = fog;
      ctx.scene.add(hemi, sun, ...pool);
      const particles = new Particles(uniforms.uResolution);
      pipeline = new Pipeline(renderer, ctx, road, boxes, particles);
      probe = new StreetProbe(renderer, ctx, road);
      moveRain = createRain(ctx, particles);
      moveSplashes = createSplashes(ctx, particles);
      moveSpray = createSpray(ctx, particles, boxes, road, ground);
      moveSmoke = createTyreSmoke(ctx, particles, boxes, road, ground);
      tracks = new TyreTracks(renderer, ctx, boxes, ground);
      setSky = createSky(ctx);
    },

    setEnvironment(next) {
      environment = next;
      if (!ctx || !pipeline) throw new Error('attach() has to come before setEnvironment()');
      sunSetup.sunFog = next !== null;
      sunSetup.cascades = next?.shadows?.reach.length ?? 0;
      shadows = next?.shadows ? new SunShadows(renderer, ctx, next, sunUniforms, (m) => surfaces.shadowTwin(m)) : null;
      pipeline.setEnvironment(next, sunUniforms);
    },

    resize(width, height) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatioCap));
      renderer.setSize(width, height, false);
      const size = renderer.getDrawingBufferSize(uniforms.uResolution.value);
      pipeline?.resize(size.x, size.y);
      if (ctx) {
        ctx.camera.aspect = width / height;
        ctx.camera.updateProjectionMatrix();
      }
    },

    render(frame) {
      if (!ctx || !pipeline) return;
      renderer.info.reset();
      stage.update(frame.dt);
      uniforms.uTime.value = frame.time;
      uniforms.uBend.value = ctx.space.bend;
      uniforms.uBendZ.value = ctx.space.pivotZ;
      boxes.update(frame, ctx.space);
      vehicleLights.update(frame, boxes);
      moveRain(frame);
      moveSplashes(frame);
      moveSpray(frame);
      moveSmoke(frame);
      ctx.camera.updateMatrixWorld();
      ctx.scene.updateMatrixWorld();

      selectFaded(ctx.lights, ctx.camera.position, pool.length, candidates, selected);
      pool.forEach((light, i) => {
        const e = selected[i]?.emitter;
        if (!e) return;
        light.position.copy(e.position);
        light.position.x += ctx!.space.bendX(e.position.z);
        light.updateMatrixWorld();
        light.color.copy(e.color);
        light.distance = e.range;
      });

      // A frozen page draws a single frame, so screenshots skip the extra work.
      if (!warm && ctx.params.t === null) warmUp(frame);

      const width = uniforms.uResolution.value.x;
      const split = stage.wiping ? Math.round(stage.line * width) : width;
      if (stage.current >= 3) {
        applyStage(stage.current);
        tracks?.update(frame);
        shadows?.render();
        probe?.update(frame);
      }
      if (split > 0) {
        applyStage(stage.current);
        pipeline.render(stage.current, { x: 0, width: split }, stage.wiping ? split : -1, frame, environment?.exposure ?? STAGE_LOOKS[stage.current].exposure);
      }
      if (split < width) {
        applyStage(stage.previous);
        pipeline.render(stage.previous, { x: split, width: width - split }, split, frame, STAGE_LOOKS[stage.previous].exposure);
      }

      stats.drawCalls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      stats.textures = renderer.info.memory.textures;
      stats.programs = renderer.info.programs?.length ?? 0;
    },
  };
}
