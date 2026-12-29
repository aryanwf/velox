import type { ConeKnocks } from './cones';
import type {
  Color,
  IUniform,
  Material,
  Matrix4,
  MeshDepthMaterial,
  MeshDepthMaterialParameters,
  MeshLambertMaterialParameters,
  MeshStandardMaterial,
  MeshStandardMaterialParameters,
  Object3D,
  PerspectiveCamera,
  Scene,
  Texture,
  Vector2,
  Vector3,
  WebGLProgramParametersWithUniforms,
} from 'three';
import type { QualitySettings } from './config';
import type { MapEnvironment } from './environment';
import type { EventBus } from './events';
import type { LightRegistry } from './lights';
import type { OnlineGame } from './online';
import type { UrlParams } from './params';
import type { Preferences } from './preferences';
import type { Rng } from './rng';
import type { GraphicsSettings } from './settings';
import type { RoadSpace } from './space';
import type { Stage, StageMaterials } from './stages';
import type { Track } from './track';
import type { Trials } from './trials';
import type { GameUi } from './ui';
import type { VehicleConfig, VehicleModelId } from './vehicleConfig';

/** The colours of a car's lamps that fall on what is around it. */
export type Lamps = Pick<VehicleConfig, 'head' | 'glow'>;
import type { WetnessField } from './wetness';

/* ---------- Simulation state: written by game, read by everyone ---------- */

export interface VehicleState {
  /** Distance along the road, metres (centre of the vehicle). */
  s: number;
  /** Lateral position, metres, + is right. */
  x: number;
  /** Heading relative to the road, radians, + is nose left (right-handed about +Y). */
  yaw: number;
  prevS: number;
  prevX: number;
  prevYaw: number;
  /** m/s along the road. */
  speed: number;
  /** -1..1, + is right. */
  steer: number;
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** Body motion from the suspension, around the rest pose. Apply as rotation.set(pitch, yaw, -roll, 'YXZ'). */
  /** Radians, + leans right. */
  roll: number;
  /** Radians, + lifts the nose. */
  pitch: number;
  /** Heave, metres around the rest height. */
  bob: number;
}

/** One wheel, in the order of VehicleSpec.wheels. Everything is measured from the resting car. */
export interface WheelState {
  /** Angle about the vertical, radians, + points right. */
  steer: number;
  /** Total rotation about the axle, radians, + rolls forward. Lock-up and wheelspin show here. */
  spin: number;
  /** Suspension travel, metres, + is the wheel moving up into the arch. */
  travel: number;
  /** Radians, + leans the top of the wheel outwards. */
  camber: number;
  /** 0 grips .. 1 slides: smoke, marks and sound. */
  slip: number;
  /** Weight on the wheel relative to rest: 0 in the air. No smoke, spray or marks without it. */
  load: number;
  /** 0 cold .. 1 glowing disc. */
  brakeHeat: number;
}

/** @deprecated The cars have wheels: use WheelState. One hover pod, in the order of VehicleSpec.pods. */
export interface PodState {
  /** Metres closer to the ground than at rest; negative when stretched. */
  compression: number;
  /** Lift relative to rest: 1 at rest, 0 with no lift. */
  load: number;
}

export interface PlayerState extends VehicleState {
  /** In the order of VehicleSpec.wheels. */
  readonly wheels: readonly WheelState[];
  rpm: number;
  redline: number;
  /** -1 reverse, 0 neutral or changing, 1 and up. */
  gear: number;
  /** 0..1, how hard the boost is firing. */
  boost: number;
  /** 0..1, boost left. */
  boostCharge: number;
  /** Main jet output after spool-up, 0..1. */
  thrust: number;
  /** Angle between the nose and the direction of travel, radians, + when sliding to the right of the nose. */
  slip: number;
  /** Front pod steering angle, radians, + points right. */
  podSteer: number;
  handbrake: boolean;
  readonly pods: readonly PodState[];
  /** 0..1, decays after a crash. */
  damageFlash: number;
  /* Optional until Gameplay writes them; Vehicles then stops deriving its own. */
  /** In reverse gear: white lights at the back. */
  reversing?: boolean;
  /** 0..1, flame at the exhausts: overrun pops, gear changes, boost. */
  exhaustFlame?: number;
  /** 0 intact .. 1 wrecked, lasting. Drives scratches, dents and loose parts. */
  damage: number;
  /**
   * Where the car was hit, 0 intact .. 1 crushed: front left, front right, side left, side right, rear left, rear right.
   * Lasts as long as `damage`. A repair clears both. Missing means intact.
   */
  hits?: number[];
}

export interface TrafficCarState extends VehicleState {
  readonly id: number;
  /** Index into TRAFFIC_SPECS. May change when a car is recycled. */
  type: number;
  /** 0..1, picks paint and wear. Changes when a car is recycled. */
  variant: number;
  lane: number;
  /** Flashing side: -1 left, 1 right. */
  indicator: -1 | 0 | 1;
  /** 1 while the driver flashes all four indicators to warn of something ahead. */
  hazard?: 0 | 1;
  /** Seconds left of the driver flashing the headlights. */
  flash?: number;
  /** 0 intact .. 1. */
  damage: number;
  /** Police light bar, 0 off .. 1 full brightness. Any value above 0 strobes; Vehicles does the flashing from frame.time. */
  siren?: number;
  /**
   * Angle of a trailer against its tractor, radians, right-handed about +Y like `yaw`: + swings the tail to the right.
   * While it is missing, Vehicles derives it from the turn rate.
   */
  hinge?: number;
  /** Out of control for good: lights fail, hazards flash, pods sag. */
  wrecked: boolean;
}

export type RivalKind = 'racer' | 'police' | 'ghost' | 'remote';

/**
 * Another racing car: an opponent, the police, the ghost of an earlier run (no collisions; draw it see-through) or
 * another player of an online race (no collisions; placed from what arrives, see `opacity`).
 * It has everything the player's car has. `type` and `variant` are for a traffic model as a stand-in.
 */
export interface RivalState extends PlayerState, TrafficCarState {
  readonly name: string;
  readonly kind: RivalKind;
  readonly config: VehicleConfig;
  /** For 'remote' cars: 1 solid, less is drawn see-through, 0 not at all. */
  opacity?: number;
}

/** How fast it should feel, for everything that sells speed: camera, motion blur, rain, wind. Written once per step. */
export interface SpeedFeel {
  /** 0..1, not linear: nearly 0 up to 100 km/h, about 0.2 at 150, 0.6 at 200 and 1 at full boost. */
  speed: number;
  /** 0..1, how hard the boost is firing. */
  boost: number;
  /** -1 hardest braking .. 1 hardest launch, smoothed. */
  accel: number;
}

export type GameMode = 'menu' | 'playing' | 'paused' | 'crashed';

export interface SimState {
  time: number;
  mode: GameMode;
  readonly player: PlayerState;
  readonly traffic: readonly TrafficCarState[];
  /** Empty outside races and pursuits. */
  readonly rivals: readonly RivalState[];
  readonly feel: Readonly<SpeedFeel>;
  score: number;
  combo: number;
  nearMisses: number;
  crashes: number;
  /** A replay is on the screen and the player has stopped it. */
  readonly replayPaused?: boolean;
  /** The cones that have been knocked over. */
  readonly cones: ConeKnocks;
}

/** Nothing on the road moves on: the pause, photo mode, or a stopped replay. */
export const pictureStands = ({ mode, replayPaused }: SimState): boolean => mode === 'paused' || replayPaused === true;

export interface FrameInfo {
  /** Simulation seconds. Drive every animation from this, never from the wall clock. */
  readonly time: number;
  /** Simulated seconds since the last frame; 0 when frozen, large after a stepTo. */
  readonly dt: number;
  /** 0..1 blend between the previous and current simulation step. */
  readonly alpha: number;
  readonly sim: SimState;
}

/** Vehicle space: origin on the road under the centre, +X right, +Y up, -Z forward. */
export type Vec3 = readonly [x: number, y: number, z: number];

export interface VehicleSpec {
  readonly name: string;
  readonly length: number;
  readonly width: number;
  /** Top of the vehicle above the road, hover gap included. */
  readonly height: number;
  /** Ground clearance under the body. */
  readonly hoverHeight: number;
  /** @deprecated Use `wheels`. Kept until the physics has moved over; the first car still has the hovercar's positions here. */
  readonly pods: readonly Vec3[];
  /** @deprecated Use the exhaust attach points. */
  readonly thrusters: readonly Vec3[];
  /** Kilograms, for collisions. */
  readonly mass: number;
  /** Front left, front right, rear left, rear right. */
  readonly wheels: readonly WheelSpec[];
  /** Metres between the axles. */
  readonly wheelbase: number;
  /** Metres between the middles of the left and right tyres. */
  readonly trackFront: number;
  readonly trackRear: number;
  readonly centreOfGravity: Vec3;
}

export interface WheelSpec {
  /** Centre of the wheel at rest; the tyre touches y = 0. */
  readonly position: Vec3;
  readonly radius: number;
  /** Width of the tyre, or of both tyres on a twin axle. */
  readonly width: number;
  readonly steered: boolean;
  readonly driven: boolean;
}

/**
 * Named points on the hero; rest positions are in HERO_ATTACH.
 * They move with the body, so effects follow roll, pitch and heave.
 */
export type AttachPoint =
  | 'exhaust_L' | 'exhaust_R'
  | 'wheel_FL' | 'wheel_FR' | 'wheel_RL' | 'wheel_RR'
  /** The driver's eyes, for a cockpit camera. */
  | 'cockpit'
  | 'head_L' | 'head_R'
  /** @deprecated The same points as the exhausts. */
  | 'thruster_L' | 'thruster_R'
  | 'tail_L' | 'tail_R'
  | 'spark_FL' | 'spark_FR' | 'spark_RL' | 'spark_RR' | 'spark_L' | 'spark_R';

export interface GarageShowroom {
  readonly active: boolean;
  /** Shows the car on the turntable instead of the street. */
  enter(): void;
  exit(): void;
  /** Camera around the car: radians, and metres from its centre. Yaw 0 looks at the tail, PI at the nose. */
  orbit(yaw: number, pitch: number, distance: number): void;
  /** Camera in the driver's seat instead, turned from straight ahead by `yaw` (+ left) and down by `pitch`. Until the next orbit(). */
  sit(yaw: number, pitch: number): void;
  /** Places the camera while active. main.ts calls it after the game has placed its own. */
  aim(camera: PerspectiveCamera): void;
}

/* ---------- Shared services ---------- */

/** Uniforms shared by reference. Written by render, readable from any shader. */
export interface SharedUniforms {
  readonly uTime: IUniform<number>;
  /** The curve of the track around the player, and the z of its first sample. See RoadSpace. */
  readonly uPath: IUniform<Texture | null>;
  readonly uPathZ: IUniform<number>;
  /** The curve near the player as a parabola, x += uBend * (z - uBendZ)^2. For effects within about 20 m. */
  readonly uBend: IUniform<number>;
  readonly uBendZ: IUniform<number>;
  /** 0 dusk .. 1 night. */
  readonly uNight: IUniform<number>;
  /** 0 dry air .. 1 full rain. 0 below stage 5. */
  readonly uRain: IUniform<number>;
  /** 0 clean mirror (stages 3-4) .. 1 reflections broken into vertical glints (5-6). */
  readonly uRipple: IUniform<number>;
  /** Roughness of asphalt outside puddles. */
  readonly uRoadRoughness: IUniform<number>;
  /** 0 dry .. 1 soaked. 0 below stage 3. */
  readonly uWetness: IUniform<number>;
  /** Tileable, sampled with world xz / PUDDLE_TILE. */
  readonly uPuddleMap: IUniform<Texture | null>;
  /**
   * Where tyres went, for every car: red is the depth pressed into snow, green the place across the tyre, blue rubber,
   * alpha water pushed aside. Read it through nsrTracks() in a standard surface.
   */
  readonly uTyreTracks: IUniform<Texture | null>;
  readonly uReflectionMap: IUniform<Texture | null>;
  readonly uReflectionMatrix: IUniform<Matrix4>;
  /** 0 below stage 3. */
  readonly uReflectionStrength: IUniform<number>;
  /** Render z from far to near of the roofed stretch in view, such as a tunnel. Empty while x > y. Written by world. */
  readonly uShelter: IUniform<Vector2>;
  /** Dims emissive surfaces before stage 4. */
  readonly uEmissiveScale: IUniform<number>;
  /** 1 while the showroom is on screen: no rain, spray, lens drops or motion blur. Written by vehicles. */
  readonly uIndoors: IUniform<number>;
  /** Drawing buffer size in pixels. */
  readonly uResolution: IUniform<Vector2>;
}

export type WetKind =
  /** Road: puddles, darkening and planar reflection. */
  | 'road'
  /** Anything else outdoors: slightly darker and glossier when wet. */
  | 'surface'
  | 'none';

/**
 * A team's own shader code inside a standard surface, for example an atlas lookup per instance.
 * patch edits the stock three.js shader before ours is added. It must leave these includes in place:
 * project_vertex, roughnessmap_fragment, emissivemap_fragment and opaque_fragment.
 */
export interface SurfaceExtension {
  /** Unique per variant of the code; materials with the same key share a program. */
  readonly key: string;
  /** The material's emissive parts are a vehicle's own lights: they shine by day as well. Street lamps and signs do not. */
  readonly ownLights?: boolean;
  patch(shader: Pick<WebGLProgramParametersWithUniforms, 'uniforms' | 'vertexShader' | 'fragmentShader'>): void;
}

/** How the shared vertex shader lays something along the track. */
export type Placement =
  /** Every vertex follows the curve: ground, walls, rails. Needs a vertex at least every 2 to 4 m along the road. */
  | 'road'
  /** Moved and turned as a whole around the origin of the mesh or instance, and kept upright: posts, trees, signs. */
  | 'rigid'
  /** Like rigid, but tilted with the slope and banking of the road. */
  | 'vehicle'
  /** Not moved. For the player's car, whose own place is where the curve starts, and for scenes away from the road. */
  | 'fixed';

/** Implemented by render, so world and vehicles never import from it. */
export interface SurfaceFactory {
  /** Stages 1-6. Handles wetness, reflections and emissive scaling. */
  standard(params: MeshStandardMaterialParameters, wet?: WetKind, extension?: SurfaceExtension, placement?: Placement): MeshStandardMaterial;
  /** Stage 0: plain diffuse colour, no textures. */
  flat(color: number | Color, options?: { map?: Texture; vertexColors?: boolean }, placement?: Placement): Material;
  /** A cheaper surface for stand-ins (standIns.ts): diffuse light only and none from car lamps (headlight and brake glow); placed and darkened by rain as `standard`. */
  plain(params: MeshLambertMaterialParameters, extension?: SurfaceExtension, placement?: Placement): Material;
  /** Depth of a shadow caster. It must be placed, and changed by the extension, exactly like its visible material. */
  depth(extension?: SurfaceExtension, placement?: Placement, params?: MeshDepthMaterialParameters): MeshDepthMaterial;
  /** Adds the road bend to any other built-in three.js material. Required for everything placed along the street. */
  bend<T extends Material>(material: T, placement?: Placement): T;
}

export interface GameContext {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly params: UrlParams;
  readonly quality: QualitySettings;
  /** Changeable while running; the object itself stays the same. */
  readonly settings: GraphicsSettings;
  /** The player's saved choices: one live object. Whoever changes it calls savePreferences. */
  readonly preferences: Preferences;
  readonly rng: Rng;
  readonly bus: EventBus;
  readonly space: RoadSpace;
  readonly track: Track;
  readonly lights: LightRegistry;
  readonly stageMaterials: StageMaterials;
  readonly wetness: WetnessField;
  readonly uniforms: SharedUniforms;
  readonly surfaces: SurfaceFactory;
  readonly stage: StageController;
}

export interface StageController {
  readonly current: Stage;
  readonly wiping: boolean;
  /** Switches stage; `wipe` false cuts immediately. */
  request(stage: Stage, wipe?: boolean): void;
}

/* ---------- Team modules ---------- */

/** A vehicle standing at the roadside: placed by world, drawn by vehicles. It is scenery and has no hit box. */
export interface ParkedVehicle {
  readonly s: number;
  readonly x: number;
  /** Height of the ground it stands on, less its hover gap. */
  readonly y: number;
  readonly yaw: number;
  /** Index into TRAFFIC_SPECS. */
  readonly type: number;
  /** 0..1, picks paint and wear. */
  readonly variant: number;
  /** Broken down or at work: its amber lights flash. */
  readonly hazard?: boolean;
}

/** A vehicle on a carriageway that nobody can reach: placed by world, drawn by vehicles with its lamps on. */
export interface OncomingVehicle {
  readonly s: number;
  readonly x: number;
  /** Radians, 0 drives with the player and pi towards them. */
  readonly yaw: number;
  /** Index into TRAFFIC_SPECS. */
  readonly type: number;
  /** 0..1, picks paint and dirt, for as long as the vehicle is in view. */
  readonly variant: number;
}

/** CITY team: src/world/index.ts exports createWorld(). */
export interface WorldModule {
  /** Always the same array; its contents change as the street is refilled. */
  readonly parked: readonly ParkedVehicle[];
  /** Always the same array, rewritten in every update(). At most 64 are drawn, without beams on the road. */
  readonly oncoming?: readonly OncomingVehicle[];
  update(frame: FrameInfo): void;
  readonly stats: { readonly chunks: number };
  /** Metres ahead at which the map ends, when that is not quality.drawDistance. */
  readonly drawDistance?: number;
  /** Light and air of the map. Left out: render uses the looks of the city. */
  readonly environment?: MapEnvironment | null;
  /** Frees everything the map made. Needed once maps change without a page reload. */
  dispose?(): void;
}

/** VEHICLES team: src/vehicles/index.ts exports createVehicles(). Hero and traffic. */
export interface VehiclesModule {
  readonly hero: Object3D;
  /** The config now shown. Change it with applyConfig, not in place. */
  readonly config: VehicleConfig;
  /** Restyles the hero at once: cheap enough to call while a colour slider moves. */
  applyConfig(config: VehicleConfig): void;
  /** Render-space position of a point on the hero as of the last update, without the road bend. Returns `out`. */
  attachPoint(name: AttachPoint, out: Vector3): Vector3;
  /** Hands over the live list of parked vehicles. Call once. */
  setParked(vehicles: readonly ParkedVehicle[]): void;
  /** The same for vehicles on a carriageway of their own. */
  setOncoming(vehicles: readonly OncomingVehicle[]): void;
  /** A car of the field, or the one asked for with applyConfig(), is still being unpacked and is not drawn yet. */
  readonly loading: boolean;
  /** Unpacks what has been asked for and the cars of `rivals`, and resolves when all are there: false if they were. */
  ready(rivals?: readonly RivalState[]): Promise<boolean>;
  /** Makes the player's car ready to be drawn, with `pause` between the steps. Otherwise the next update() does. */
  prepare(pause: () => Promise<void>): Promise<void>;
  /** Unpacks the other cars, one at a time, each once `spare` resolves. */
  unpackRest(spare: () => Promise<void>): Promise<void>;
  readonly garage: GarageShowroom;
  update(frame: FrameInfo): void;
}

/** GAMEPLAY team: src/game/index.ts exports createGame(). */
export interface GameModule {
  readonly sim: SimState;
  /** What UI shows and may ask for. */
  readonly ui: GameUi;
  /** What a race room asks for. */
  readonly online: OnlineGame;
  /** One fixed step. Must not touch the DOM, three.js objects or the wall clock. `still` holds the run, as while the garage is open. */
  step(dt: number, still?: boolean): void;
  /** Camera and audio; once per rendered frame, after vehicles. */
  update(frame: FrameInfo): void;
  reset(seed: number): void;
}

/** Told when a pass of render begins and ends. Passes can be nested. */
export interface PassTimer {
  push(name: string): void;
  pop(): void;
}

/** GRAPHICS team: src/render/index.ts exports createRender(). */
export interface RenderModule {
  readonly surfaces: SurfaceFactory;
  readonly uniforms: SharedUniforms;
  readonly stage: StageController;
  readonly gpu: string;
  attach(ctx: GameContext): void;
  /** The map's light and air. Call once, before the first frame; null is the city. */
  setEnvironment(environment: MapEnvironment | null): void;
  /** Hands the shaders of the whole scene to the driver without waiting. The result tells how many are ready, 0..1. */
  prepareShaders(): () => readonly [ready: number, of: number];
  /** Hands over the live list of parked vehicles, for their shade. Call once. */
  setParked(vehicles: readonly ParkedVehicle[]): void;
  /** Asked every frame for the model that the player drives, which sets the size of shade, spray and tracks. Call once. */
  setPlayerModel(model: () => VehicleModelId): void;
  /** Asked every frame for the player's headlamp and underglow colours, which fall on the road. Call once. */
  setPlayerLamps(lamps: () => Lamps): void;
  /** `pixelRatio` sets the drawing resolution outright, whatever the screen's scaling. */
  resize(width: number, height: number, pixelRatio?: number): void;
  render(frame: FrameInfo): void;
  /**
   * Asked every frame whether this computer is a weaker one, whose picture is drawn at 75 % per side at most, enlarged and
   * sharpened. Switching the automatic resolution off takes that away too.
   */
  capResolution(wanted: () => boolean): void;
  /** What is drawn now: the share of the canvas per side, and whether it is sharpened as it is enlarged. */
  readonly shown: { readonly share: number; readonly sharpened: boolean };
  /** Switches the cheaper ways of drawing that are on trial. The next picture shows them. */
  setTrials(trials: Trials): void;
  /** For the benchmark alone: tells `timer` about every pass from now on. Call after the first frame. */
  timePasses(timer: PassTimer): void;
  readonly stats: { drawCalls: number; triangles: number; textures: number; programs: number };
}

/** Between the last two steps. `out` is for those who ask every frame and would leave an object behind each time. */
export function lerpState(v: VehicleState, alpha: number, out = { s: 0, x: 0, yaw: 0 }): { s: number; x: number; yaw: number } {
  out.s = v.prevS + (v.s - v.prevS) * alpha;
  out.x = v.prevX + (v.x - v.prevX) * alpha;
  out.yaw = v.prevYaw + (v.yaw - v.prevYaw) * alpha;
  return out;
}
