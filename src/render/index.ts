import {
  Color,
  DataTexture,
  DirectionalLight,
  FloatType,
  FogExp2,
  HemisphereLight,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  PointLight,
  RedFormat,
  RGBAFormat,
  RepeatWrapping,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { gritShare } from '../core/motorway';
import type { MapEnvironment } from '../core/environment';
import type { UrlParams } from '../core/params';
import { Rng } from '../core/rng';
import { PATH_SAMPLES } from '../core/space';
import type { Stage } from '../core/stages';
import type { SurfaceKind, SurfaceSample } from '../core/track';
import type { Trials } from '../core/trials';
import type { FrameInfo, GameContext, Lamps, RenderModule, SharedUniforms } from '../core/types';
import type { WetnessField } from '../core/wetness';
import { withAllShown } from './allShown';
import { CityConditions } from './conditions';
import { useDrawOrder } from './drawOrder';
import { drawnSize } from './drawnSize';
import type { GroundSampler } from './ground';
import { selectFaded, type PooledLight } from './lightPool';
import { STAGE_LOOKS } from './looks';
import { MapShadows } from './mapShadows';
import { Particles } from './particles';
import { timed } from './passTimes';
import { Pipeline } from './pipeline';
import { FULL_PIXELS, QUALITY_PRESETS } from './quality';
import { createRain } from './rain';
import { updateShownMatrices } from './shownMatrices';
import { createSky, type CitySky } from './sky';
import { createSnowfall } from './snowfall';
import { createSparks } from './sparks';
import { SnowSpray } from './snowSpray';
import { shutterAt } from './motionBlur';
import { StreetProbe } from './streetProbe';
import { StageManager } from './stageManager';
import { RESOLUTION_STEPS, ResolutionGovernor } from './resolution';
import { createSplashes } from './splashes';
import { createSpray } from './spray';
import { StandIns } from './standIns';
import { createSurfaces, type RoadUniforms, type StreetUniforms } from './surfaces';
import { createTyreSmoke } from './tyreSmoke';
import { copyRows, TyreTracks } from './tyreTracks';
import { VehicleBoxes } from './vehicleBoxes';
import { VehicleLights } from './vehicleLights';
import { STREET_GLOW } from './volumetrics';
import { createWaveTexture } from './waves';

export { QUALITY_PRESETS };

/** Light on the edges of a car, as a multiple of the glow of the night sky. */
const CAR_RIM = 2;
/** Colour of the light from below. */
const GROUND_BOUNCE = { night: new Color(0x3a3f48), day: new Color(0xa39c90) } as const;
/** How much snow a tyre throws up and presses down. */
const LOOSE_SNOW: Partial<Record<SurfaceKind, number>> = { packedSnow: 0.75, deepSnow: 1, ice: 0.3 };

export function createRender(canvas: HTMLCanvasElement, params: UrlParams, wetness: WetnessField): RenderModule {
  const quality = QUALITY_PRESETS[params.quality];
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  useDrawOrder(renderer);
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
    uPath: { value: null },
    uPathZ: { value: 0 },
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
  let lamps: () => Lamps | null = () => null;
  const road: RoadUniforms & StreetUniforms = {
    uWaves: { value: createWaveTexture(new Rng(params.seed).fork('waves')) },
    uReflectionDepth: { value: null },
    uReflectionInverse: { value: new Matrix4() },
    uCarRim: { value: new Color(0) },
    uMirrorLevel: { value: 0 },
    uCarPlace: { value: vehicleLights.place },
    uCarShine: { value: vehicleLights.shine },
    uCarGround: { value: vehicleLights.ground },
    uCarHead: { value: vehicleLights.head },
    uCarGlow: { value: vehicleLights.glow },
    uStreetA: { value: null },
    uStreetB: { value: null },
    uStreetPosA: { value: new Vector3() },
    uStreetPosB: { value: new Vector3() },
    uStreetMix: { value: 1 },
    uStreetOn: { value: 0 },
    uStreetGlow: { value: new Color(0) },
  };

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
  const selected: PooledLight[] = [];
  const boxes = new VehicleBoxes();
  let moveRain: (frame: FrameInfo) => void = () => {};
  let moveSplashes: (frame: FrameInfo) => void = () => {};
  let moveSpray: (frame: FrameInfo) => void = () => {};
  let moveSmoke: (frame: FrameInfo) => void = () => {};
  let tracks: TyreTracks | null = null;
  let snowSpray: SnowSpray | null = null;
  let moveSparks: (frame: FrameInfo) => void = () => {};
  const underWheel: SurfaceSample = { height: 0, normal: [0, 1, 0], wet: 0, water: 0, curvature: 0, kind: 'asphalt' };
  const ground: GroundSampler = (s, x, out) => {
    const { kind } = ctx!.track.surface(s, x, underWheel);
    // The grit beside the motorway's lanes throws up a little of the snow that lies there.
    out.snow = Math.max(LOOSE_SNOW[kind] ?? 0, 0.3 * gritShare(ctx!.track, s, x, 0.2));
    out.water = out.snow > 0 ? 0 : uniforms.uWetness.value * (0.35 + 0.65 * wetness.puddleAt(x, s));
    out.rubber = out.snow > 0 ? 0 : kind === 'pavement' ? 0.5 : 1;
    return out;
  };
  let probe: StreetProbe | null = null;
  let standIns: StandIns | null = null;
  const governor = new ResolutionGovernor();
  let lastFrame = Number.NaN;
  let adaptive = true;
  let warm = false;
  /** Something may be needed that is not on the graphics card yet. */
  let cold = true;
  let trials: Trials = new Set();
  let weaker: () => boolean = () => false;
  /** Whether the picture is capped for a weaker computer, as last sized. */
  let capped = false;
  const shown = { share: 1, sharpened: false };
  const cap = () => ctx?.settings.dynamicResolution !== false && weaker();

  function useTrials(): void {
    pipeline?.setTrials(trials);
    probe?.setTrials(trials);
    standIns?.setOn(trials.has('simple'));
    if (standIns?.unsent) cold = true;
  }

  /** Builds the shaders of the scene, and those of the stand-ins while they are on. */
  function compile(): void {
    pipeline!.compile();
    if (!standIns!.apply()) return;
    pipeline!.compile();
    standIns!.restore();
  }

  /** Sizes everything but the canvas. */
  function sizeTargets(): void {
    const canvas = renderer.getDrawingBufferSize(new Vector2());
    const governed = ctx?.settings.dynamicResolution === false ? 1 : governor.scale;
    capped = cap();
    // The trial is the same cap, asked for in the address.
    const limited = capped || trials.has('scale75');
    const at = (step: number) => drawnSize({ width: canvas.x, height: canvas.y }, quality.name, limited, step);
    const drawn = at(governed);
    uniforms.uResolution.value.set(drawn.width, drawn.height);
    pipeline?.resize(drawn, RESOLUTION_STEPS.map(at), canvas.x, canvas.y, limited || governed < 1);
    shown.share = drawn.width / canvas.x;
    shown.sharpened = pipeline?.sharpened ?? false;
  }

  /** The one place that looks at the clock: how sharp the picture is may depend on the machine, what it shows may not. */
  function adaptResolution(frame: FrameInfo): void {
    const now = performance.now();
    const ms = now - lastFrame;
    lastFrame = now;
    // Switched in the menu: a lowered picture gets its full size back at once.
    if (ctx!.settings.dynamicResolution !== adaptive || cap() !== capped) {
      adaptive = ctx!.settings.dynamicResolution;
      sizeTargets();
    }
    // Frozen pictures always have full resolution.
    if (frame.dt <= 0 || ctx!.params.t !== null || !ctx!.settings.dynamicResolution || Number.isNaN(ms)) return;
    // A pause or a hidden tab says nothing about how fast the game runs.
    if (frame.sim.mode === 'paused' || document.hidden) return governor.interrupt();
    if (governor.frame(ms)) sizeTargets();
  }
  let environment: MapEnvironment | null = null;
  let shadows: MapShadows | null = null;
  let sky: CitySky | null = null;
  let moveSnow: (frame: FrameInfo, amount: number) => void = () => {};
  /** Only for the city; the other maps bring their own light. */
  let conditions: CityConditions | null = null;

  function applyStage(target: Stage): void {
    const look = conditions?.look(target) ?? STAGE_LOOKS[target];
    sky?.set(look);
    sky?.aim(ctx!.space.heading, environment?.sun ?? null);
    fog.color.set(look.fogColor);
    fog.density = look.fogDensity;
    hemi.intensity = look.hemi;
    hemi.groundColor.copy(GROUND_BOUNCE.night);
    sun.intensity = look.sun;
    uniforms.uEmissiveScale.value = look.emissive;
    uniforms.uWetness.value = look.wetness;
    uniforms.uReflectionStrength.value = look.reflection;
    uniforms.uNight.value = look.night;
    uniforms.uRain.value = look.rain;
    uniforms.uRipple.value = look.ripple;
    uniforms.uRoadRoughness.value = look.roadRoughness;
    road.uStreetGlow.value.copy(STREET_GLOW).multiplyScalar(Math.min(1, look.haze * 130));
    pool.forEach((light, i) => {
      const e = selected[i];
      light.intensity = e ? e.emitter.intensity * e.weight * look.lamps : 0;
    });
    if (environment) applyEnvironment(environment);
    ctx!.stageMaterials.apply(target);
  }

  /** A map's own light and air, over the looks of the city. */
  function applyEnvironment(env: MapEnvironment): void {
    const { scene } = ctx!;
    const dome = scene.getObjectByName('sky');
    if (dome && env.sky) dome.visible = false;
    scene.environment = env.light;
    scene.environmentIntensity = env.lightIntensity;
    scene.environmentRotation.set(0, env.skyTurn, 0);
    hemi.intensity = env.light ? 0 : env.lightIntensity;
    // By day the walls near the street live off the light that the road throws back.
    hemi.groundColor.copy(GROUND_BOUNCE.night).lerp(GROUND_BOUNCE.day, 1 - env.night);
    sun.position.copy(env.sun.direction);
    sun.color.copy(env.sun.color);
    sun.intensity = env.sun.intensity;
    fog.color.copy(env.fog.color);
    // Without haze of its own, the volumetric pass draws the map's fog.
    fog.density = env.haze ? env.fog.density : 0;
    uniforms.uNight.value = env.night;
    // Never quite off: a lit sign can still be told from a dead one at noon.
    uniforms.uEmissiveScale.value = Math.max(env.night, 0.08);
    uniforms.uWetness.value = env.wetness;
    uniforms.uRain.value = env.precipitation.kind === 'rain' ? env.precipitation.amount : 0;
    uniforms.uRipple.value = uniforms.uRain.value > 0 ? 1 : 0;
    uniforms.uReflectionStrength.value = env.mirrorY === null ? 0 : 1;
    // This glow stands for the city's haze.
    road.uStreetGlow.value.setRGB(0, 0, 0);
    road.uCarRim.value.copy(env.fog.color).multiplyScalar(env.night * CAR_RIM);
    // Lamps and signs go off by day; a car's own lights do not.
    pool.forEach((light, i) => {
      if (selected[i]?.emitter.kind !== 'vehicle') light.intensity *= env.night;
    });
  }

  /** Null is the city at night. Its shaders are built again when the first sun with shadows appears, so do that in a menu. */
  function useEnvironment(next: MapEnvironment | null): void {
    environment = next;
    pipeline!.environment = next;
    if (shadows) shadows.map = next;
    if (!next?.shadows || shadows) return;
    // The sun with shadows replaces the plain one.
    ctx!.scene.remove(sun);
    // A map with light from its sky needs no hemisphere light.
    if (next.light) ctx!.scene.remove(hemi);
    shadows = new MapShadows(renderer, ctx!, next);
    pipeline!.setShadows(shadows);
    snowSpray?.useSun(shadows.uniforms);
    // Every shader changes with the kind of sun: build them all now rather than one by one while driving.
    warm = false;
  }

  /** Sends everything that may be needed to the graphics card. */
  function sendAll(): void {
    cold = false;
    probe!.warm();
    // Shadows have shaders and shapes of their own.
    withAllShown(ctx!.scene, () => shadows?.render());
    pipeline!.warm();
  }

  /** Builds the shaders of the look on screen, including those of objects that are still out of sight. */
  function warmUp(frame: FrameInfo): void {
    warm = true;
    applyStage(stage.current);
    compile();
    pipeline!.render(stage.current, { x: 0, width: 1 }, -1, frame, 1);
  }

  return {
    surfaces: createSurfaces(uniforms, road),
    uniforms,
    stage,
    gpu,
    stats,
    shown,

    attach(context) {
      ctx = context;
      uniforms.uPath.value = new DataTexture(ctx.space.path, PATH_SAMPLES, 2, RGBAFormat, FloatType);
      standIns = new StandIns(ctx.scene);
      ctx.bus.on('scene:changed', () => {
        cold = true;
        standIns!.sceneChanged();
        shadows?.sceneChanged();
      });
      ctx.scene.fog = fog;
      // render() does it once per frame; three.js would go through every object again for each pass.
      ctx.scene.matrixWorldAutoUpdate = false;
      ctx.scene.add(hemi, sun, ...pool);
      const particles = new Particles(uniforms.uResolution);
      pipeline = new Pipeline(renderer, ctx, road, boxes, particles, standIns);
      probe = new StreetProbe(renderer, ctx, road, standIns);
      moveRain = createRain(ctx, particles);
      moveSplashes = createSplashes(ctx, particles);
      moveSpray = createSpray(ctx, particles, boxes, road, ground);
      moveSmoke = createTyreSmoke(ctx, particles, boxes, road, ground);
      moveSparks = createSparks(ctx, particles);
      snowSpray = new SnowSpray(ctx, particles, boxes, road, ground);
      tracks = new TyreTracks(ctx, ground, copyRows(renderer));
      moveSnow = createSnowfall(ctx, particles, road);
      sky = createSky(ctx);
      useTrials();
    },

    capResolution(wanted) {
      weaker = wanted;
      if (pipeline) sizeTargets();
    },

    setTrials(next) {
      trials = next;
      useTrials();
      if (pipeline) sizeTargets();
    },

    prepareShaders() {
      applyStage(stage.current);
      compile();
      // Missing in the types of three.js. Without the browser's help it always answers yes.
      const programs = [...(renderer.info.programs ?? [])] as unknown as { isReady(): boolean; getUniforms(): unknown }[];
      let before = 0;
      let since = performance.now();
      return () => {
        const waiting = programs.filter((p) => !p.isReady());
        if (waiting.length !== before) since = performance.now();
        before = waiting.length;
        // Only asking can take much longer than insisting, so now and then this waits for one of them.
        if (performance.now() - since > 300 && waiting.length > 0) {
          waiting[0]!.getUniforms();
          since = performance.now();
        }
        return [programs.length - waiting.length, programs.length];
      };
    },

    setEnvironment(next) {
      if (!ctx) throw new Error('attach() has to come before setEnvironment()');
      if (next) useEnvironment(next);
      else if (ctx.track.map === 'city') conditions = new CityConditions();
    },

    setParked(vehicles) {
      boxes.parked = vehicles;
    },

    setPlayerModel(model) {
      boxes.playerModel = pipeline!.windscreen.playerModel = model;
    },

    setPlayerLamps(player) {
      lamps = player;
    },

    timePasses(timer) {
      pipeline!.timePasses(timer);
      if (shadows) timed(shadows, 'render', timer, 'shadows');
      timed(probe!, 'update', timer, 'street cube');
      timed(tracks!, 'update', timer, 'tyre tracks');
      timed(snowSpray!, 'update', timer, 'snow spray');
    },

    resize(width, height, pixelRatio) {
      const enough = Math.max(1, Math.sqrt(FULL_PIXELS[quality.name] / (width * height)));
      renderer.setPixelRatio(pixelRatio ?? Math.min(window.devicePixelRatio, enough));
      renderer.setSize(width, height, false);
      sizeTargets();
      if (ctx) {
        ctx.camera.aspect = width / height;
        ctx.camera.updateProjectionMatrix();
      }
    },

    render(frame) {
      if (!ctx || !pipeline) return;
      renderer.info.reset();
      adaptResolution(frame);
      stage.update(frame.dt);
      uniforms.uTime.value = frame.time;
      uniforms.uPath.value!.needsUpdate = true;
      uniforms.uPathZ.value = ctx.space.pathZ;
      uniforms.uBend.value = ctx.space.curvature / 2;
      uniforms.uBendZ.value = ctx.space.pivotZ;
      if (conditions?.update(ctx.settings, ctx.space.heading)) useEnvironment(conditions.environment);
      // Wheels need to know how wet it is, in the very first frame too.
      applyStage(stage.current);
      boxes.update(frame, ctx.space, ctx.camera.position);
      vehicleLights.update(boxes, lamps());
      moveRain(frame);
      moveSplashes(frame);
      moveSpray(frame);
      moveSparks(frame);
      snowSpray?.update(environment, shutterAt(frame, ctx.settings.motionBlur));
      moveSmoke(frame);
      const falling = environment?.precipitation;
      moveSnow(frame, falling?.kind === 'snow' ? falling.amount : 0);
      ctx.camera.updateMatrixWorld();
      shadows?.update();
      // Everything that shows or hides has done so by now: hidden objects get no matrices.
      updateShownMatrices(ctx.scene);
      // Before the shadows, which are then drawn again without what is hidden. Frozen pictures draw only what they show.
      if (cold && ctx.params.t === null) sendAll();
      shadows?.render();

      selectFaded(ctx.lights, ctx.camera.position, pool.length, selected);
      pool.forEach((light, i) => {
        const e = selected[i]?.emitter;
        if (!e) return;
        light.position.copy(e.position);
        ctx!.space.place(light.position);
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
        tracks?.update(frame, boxes.playerSpec);
        probe?.update(frame);
      }
      if (split > 0) {
        applyStage(stage.current);
        pipeline.looks = (s) => conditions?.look(s) ?? STAGE_LOOKS[s];
        pipeline.render(stage.current, { x: 0, width: split }, stage.wiping ? split : -1, frame, environment?.exposure ?? (conditions?.look(stage.current) ?? STAGE_LOOKS[stage.current]).exposure);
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
