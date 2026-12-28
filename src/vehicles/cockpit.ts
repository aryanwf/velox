import { CanvasTexture, SRGBColorSpace, Vector3, Vector4, type IUniform, type Matrix4, type Texture } from 'three';
import { trackPoint } from '../core/track';
import type { GameContext, PlayerState } from '../core/types';
import type { VehicleModelId } from '../core/vehicleConfig';
import type { BuiltModel } from './carModels';
import { MOVES } from './insideMirror';

type Triple = readonly [number, number, number];

interface Cabin {
  /** driver_x, dash_y and dash_z of road.cockpit() in tools/blender. */
  readonly dash: Triple;
  /** Middle of the mirror inside, and of the right-hand mirror outside. */
  readonly inside: Triple;
  readonly outside: Triple;
  /** Height and place of the foot and the top of the windscreen, from ROOF in tools/blender. */
  readonly glass: readonly [number, number, number, number];
}

export const CABINS: Readonly<Record<VehicleModelId, Cabin>> = {
  h7: { dash: [-0.3, 0.8, -0.5], inside: [0, 1.033, -0.158], outside: [0.936, 0.895, -0.65], glass: [0.842, -1.01, 1.112, -0.28] },
  hatch: { dash: [-0.33, 0.925, -0.3], inside: [0, 1.253, -0.038], outside: [0.868, 0.988, -0.431], glass: [0.958, -0.68, 1.348, -0.13] },
  muscle: { dash: [-0.36, 0.915, -0.2], inside: [0, 1.193, 0.027], outside: [0.93, 1, -0.41], glass: [0.962, -0.6, 1.28, -0.03] },
  rally: { dash: [-0.35, 0.925, -0.32], inside: MOVES.rally.glass, outside: [0.905, 0.988, -0.453], glass: [0.952, -0.72, 1.35, -0.08] },
  gt: { dash: [-0.36, 0.85, -0.16], inside: MOVES.gt.glass, outside: [0.945, 0.948, -0.313], glass: [0.9, -0.58, 1.218, 0.06] },
  hyper: { dash: [-0.31, 0.725, -0.46], inside: [-0.075, 0.949, -0.265], outside: [0.92, 0.785, -0.653], glass: [0.775, -0.84, 1.052, -0.12] },
};

export interface CockpitUniforms {
  /** Where the driver's eyes are. The shader compares the camera with it, so that it is right in the very first frame. */
  readonly uSeat: IUniform<Vector3>;
  readonly uDash: IUniform<Vector3>;
  readonly uMirrorIn: IUniform<Vector3>;
  readonly uMirrorOut: IUniform<Vector3>;
  readonly uGlassEdges: IUniform<Vector4>;
  /** Revs, speed and boost, each 0..1 of its dial. */
  readonly uGauges: IUniform<Vector3>;
  /** Lamps in the cluster: handbrake, damage, change up. */
  readonly uWarnings: IUniform<Vector3>;
  readonly uScreen: IUniform<Texture | null>;
}

export const cockpitUniforms = (): CockpitUniforms => ({
  uSeat: { value: new Vector3(0, -99, 0) },
  uDash: { value: new Vector3() },
  uMirrorIn: { value: new Vector3() },
  uMirrorOut: { value: new Vector3() },
  uGlassEdges: { value: new Vector4() },
  uGauges: { value: new Vector3() },
  uWarnings: { value: new Vector3() },
  uScreen: { value: null },
});

/** Zone numbers the shader needs; the list is in heroMaterial.ts. */
type ZoneIndex = (name: 'accent' | 'rubber' | 'tail' | 'screen' | 'interior' | 'leather' | 'mirror') => number;

export const COCKPIT_VERTEX_HEAD = /* glsl */ `
uniform vec3 uSeat;
uniform float uStudio;
uniform float uRain;
uniform vec4 uGlassEdges;
`;

/** The parked wipers go while it rains: render draws moving ones on the glass. */
export const cockpitVertex = (zone: ZoneIndex): string => /* glsl */ `
if (uRain > 0.02 && uStudio < 0.5 && distance((uCarInverse * vec4(cameraPosition, 1.0)).xyz, uSeat) < 0.35 && (int(vZone) == ${zone('rubber')} || int(vZone) == ${zone('mirror')})) {
  float up = (vPlace.z - uGlassEdges.y) / (uGlassEdges.w - uGlassEdges.y);
  float off = vPlace.y - mix(uGlassEdges.x, uGlassEdges.z, up);
  if (up > -0.02 && up < 0.45 && off > -0.06 && off < 0.035 && abs(vPlace.x) < 0.62) transformed = vec3(0.0, uGlassEdges.x - 0.15, uGlassEdges.y);
}
`;

export const COCKPIT_HEAD = /* glsl */ `
uniform mat4 uCarInverse;
uniform vec3 uSeat;
uniform vec3 uDash;
uniform vec3 uMirrorIn;
uniform vec3 uMirrorOut;
uniform vec3 uGauges;
uniform vec3 uWarnings;
uniform sampler2D uScreen;

/** One dial over its printed ticks. p is 1 at the rim, value 0..1; the needle turns clockwise from lower left. */
void dial(vec2 p, float value, float pixel, bool tick, bool print, inout vec3 base, inout vec3 glow) {
  float d = length(p);
  if (d > 1.0) return;
  float turn = (atan(p.x, p.y) + 2.2) / 4.4;
  if (print) {
    glow = tick ? (turn > 0.8 ? vec3(0.9, 0.10, 0.04) : vec3(0.55, 0.62, 0.62)) * 0.7 : vec3(0.0);
    base = vec3(0.012);
  }
  // A thin arc follows the needle.
  if (turn > 0.0 && turn < value) glow += vec3(0.10, 0.32, 0.36) * smoothstep(pixel, 0.0, abs(d - 0.93) - 0.025);
  float at = -2.2 + 4.4 * clamp(value, 0.0, 1.0);
  vec2 along = vec2(sin(at), cos(at));
  float reach = dot(p, along);
  float across = abs(p.x * along.y - p.y * along.x);
  float needle = smoothstep(pixel, 0.0, across - mix(0.050, 0.018, clamp(reach, 0.0, 1.0))) * step(-0.18, reach) * step(reach, 0.84);
  glow = mix(glow, vec3(1.5, 0.28, 0.06), needle);
  float hub = smoothstep(0.13, 0.11, d);
  glow *= 1.0 - hub;
  base = mix(base, vec3(0.05), hub);
}
`;

/** After the paint has decided on carBase, carSurface and carGlow. */
export const cockpitPaint = (zone: ZoneIndex): string => /* glsl */ `
vec3 behind = vec3(0.0);
vec3 eye = (uCarInverse * vec4(cameraPosition, 1.0)).xyz;
if (uStudio < 0.5 && distance(eye, uSeat) < 0.35) {
  float pixel = max(length(dFdx(vPlace)), length(dFdy(vPlace)));
  vec3 at = vPlace - uDash;
  bool print = zone == ${zone('screen')} || zone == ${zone('tail')};
  // The shell is lined inside, and the paddles behind the wheel are black.
  if ((zone < 4 && !gl_FrontFacing) || (zone == ${zone('accent')} && at.z > -0.05 && at.z < 0.35 && at.y > -0.35 && at.y < 0.2 && abs(at.x) < 0.25)) {
    carBase = vec3(0.020, 0.021, 0.023);
    carSurface = vec4(0.8, 0.0, 0.0, 0.0);
    carGlow = vec3(0.0);
  }
  vec2 shown = vec2((vPlace.x - 0.02) / 0.232, (at.y + 0.017) / 0.1015) + 0.5;
  if (zone == ${zone('screen')}) {
    if (at.z < 0.08 && all(greaterThan(shown, vec2(0.0))) && all(lessThan(shown, vec2(1.0)))) {
      carGlow = texture2D(uScreen, shown).rgb * 0.55;
      carBase = vec3(0.006);
      carSurface = vec4(0.3, 0.0, 0.0, 0.0);
    } else carGlow *= 0.4;
  }
  // The cluster behind the wheel: revs in the middle, speed on the left, boost on the right.
  if (at.z > -0.02 && at.z < 0.06 && abs(at.x) < 0.145 && abs(at.y) < 0.05 && (print || zone == ${zone('rubber')})) {
    vec2 p = at.xy - vec2(0.0, 0.002);
    float side = abs(p.x) < 0.0505 ? 0.0 : sign(p.x);
    float size = side == 0.0 ? 0.036 : 0.027;
    vec2 q = (p - vec2(side * 0.092, 0.0)) / size;
    // The needles of the model end where its ticks begin.
    dial(q, side == 0.0 ? uGauges.x : side < 0.0 ? uGauges.y : uGauges.z, pixel / size, print && length(q) > 0.655, print, carBase, carGlow);
    for (int i = 0; i < 4; i++) {
      vec2 spot = vec2(i < 2 ? -0.0505 : 0.0505, i % 2 == 0 ? 0.024 : -0.024);
      float lit = i == 0 ? uWarnings.x : i == 1 ? uWarnings.y : i == 2 ? uWarnings.z : 1.0;
      vec3 tint = i == 0 ? vec3(1.0, 0.08, 0.04) : i == 1 ? vec3(1.0, 0.45, 0.03) : i == 2 ? vec3(1.0, 0.06, 0.03) : vec3(0.08, 0.7, 0.2);
      carGlow += tint * (0.03 + 0.9 * lit) * smoothstep(pixel, 0.0, length(p - spot) - 0.0032);
    }
  }
  // Light from the instruments on the wheel, the dashboard and whatever is close.
  if (zone == ${zone('interior')} || zone == ${zone('leather')} || zone == ${zone('rubber')} || zone == 3) {
    vec3 cluster = uDash + vec3(0.0, 0.0, 0.05) - vPlace;
    vec3 screen = vec3(0.02, uDash.y - 0.017, uDash.z + 0.06) - vPlace;
    float close = exp(-length(cluster) * 6.0) + 0.8 * exp(-length(screen) * 6.0);
    carGlow += vec3(0.55, 0.85, 1.0) * 0.035 * close * mix(0.15, 1.0, uNight) * (0.4 + 0.6 * masks.r);
  }
  // The mirrors: where the driver would look, spread a little, and turned to show the street straight behind.
  if (zone == ${zone('mirror')} && vCarNormal.z > 0.6) {
    bool inside = abs(vPlace.x) < 0.2 && abs(vPlace.y - uMirrorIn.y) < 0.06;
    bool outside = abs(vPlace.x) > 0.6 && abs(vPlace.z - uMirrorOut.z) < 0.06;
    if (inside || outside) {
      vec3 middle = inside ? uMirrorIn : vec3(sign(vPlace.x) * uMirrorOut.x, uMirrorOut.yz);
      // Measured flat across the glass: angles would bend the horizon.
      vec2 off = (vPlace.xy - middle.xy) / distance(middle, eye);
      behind = normalize(vec3(off.x * 2.0 + (inside ? 0.0 : sign(vPlace.x) * 0.16), off.y * 2.0 + 0.03, 1.0));
    }
  }
  diffuseColor.rgb = carBase;
}
`;

/** After the reflections. */
export const COCKPIT_MIRRORS = /* glsl */ `
if (behind.z > 0.0) {
  reflectedLight.directDiffuse = reflectedLight.directSpecular = reflectedLight.indirectDiffuse = reflectedLight.indirectSpecular = vec3(0.0);
  // Below the horizon lies the road. It throws the street back upside down: blurred, stretched towards the viewer,
  // strongest at a flat angle, and far better when it is wet. One look at the street serves both halves.
  float down = smoothstep(0.004, -0.022, behind.y);
  // Never below the horizon: nsrStreet() dims what it is asked for there, which drew dark dashes along it.
  vec3 toStreet = nsrStraighten(normalize(vec3(behind.x, max(mix(behind.y, -behind.y * 0.55 + 0.012, down), 0.0), behind.z)));
  vec4 street = nsrStreet(toStreet, 0.30 * down * smoothstep(0.0, -0.10, behind.y) + 0.06 * down);
  float flatness = exp(min(behind.y, 0.0) * 7.0);
  vec3 asphalt = vec3(0.016, 0.018, 0.022) + street.rgb * mix(0.05, 0.16 + 0.42 * flatness, uWetness);
  totalEmissiveRadiance = mix(vec3(0.02), mix(street.rgb * 0.8, asphalt * 0.8, down), street.a);
}
`;

const WIDTH = 384;
const HEIGHT = 172;
const TOP_SPEED = 340;

/** Map, gear, speed and lap time on the centre screen. */
class CentreScreen {
  private readonly canvas = document.createElement('canvas');
  private readonly g = this.canvas.getContext('2d')!;
  readonly texture = new CanvasTexture(this.canvas);
  private readonly path: (readonly [number, number])[] = [];
  /** The line through them, made once: the screen is drawn anew with every change of speed. */
  private outline: Path2D | null = null;
  private shown = '';

  constructor(private readonly ctx: GameContext) {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    // The route from above, from its curvature.
    const steps = 1200;
    const point = trackPoint();
    const length = ctx.track.length;
    let [x, y, heading] = [0, 0, 0];
    const raw: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      raw.push([x, y]);
      heading += ctx.track.sample((i / steps) * length, point).curvature * (length / steps);
      x += Math.sin(heading);
      y -= Math.cos(heading);
    }
    const xs = raw.map((p) => p[0]);
    const ys = raw.map((p) => p[1]);
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    const [wide, high] = [Math.max(...xs) - left, Math.max(...ys) - top];
    const scale = Math.min(150 / Math.max(wide, 1), 136 / Math.max(high, 1));
    for (const [px, py] of raw) this.path.push([92 + (px - left - wide / 2) * scale, HEIGHT / 2 + (py - top - high / 2) * scale]);
  }

  draw(player: PlayerState, s: number, lap: number): void {
    const share = this.ctx.track.wrap(s) / this.ctx.track.length;
    const here = this.path[Math.min(this.path.length - 1, Math.max(0, Math.round(share * (this.path.length - 1))))]!;
    const gear = player.gear < 0 ? 'R' : player.gear === 0 ? 'N' : String(player.gear);
    const speed = String(Math.round(Math.abs(player.speed) * 3.6));
    const time = `${Math.floor(lap / 60)}:${(lap % 60).toFixed(1).padStart(4, '0')}`;
    const now = `${here[0].toFixed(0)} ${here[1].toFixed(0)} ${gear} ${speed} ${time}`;
    if (now === this.shown) return;
    this.shown = now;
    const { g } = this;
    g.fillStyle = '#05080a';
    g.fillRect(0, 0, WIDTH, HEIGHT);
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = '#5d757c';
    g.lineWidth = 5;
    if (!this.outline) {
      const outline = (this.outline = new Path2D());
      this.path.forEach(([x, y], i) => (i === 0 ? outline.moveTo(x, y) : outline.lineTo(x, y)));
    }
    g.stroke(this.outline);
    g.fillStyle = '#ff6a1f';
    g.beginPath();
    g.arc(here[0], here[1], 8, 0, 7);
    g.fill();
    g.fillStyle = '#26343a';
    g.fillRect(190, 18, 2, HEIGHT - 36);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillStyle = '#c9d6d8';
    g.font = 'bold 84px "Bahnschrift", "Arial Narrow", sans-serif';
    g.fillText(gear, 212, 62);
    g.textAlign = 'right';
    g.font = 'bold 54px "Bahnschrift", "Arial Narrow", sans-serif';
    g.fillText(speed, 366, 54);
    g.fillStyle = '#7f959b';
    g.font = '20px "Bahnschrift", "Arial Narrow", sans-serif';
    g.fillText('km/h', 366, 92);
    g.fillStyle = '#a9babd';
    g.font = '36px "Bahnschrift", "Arial Narrow", sans-serif';
    g.fillText(time, 366, 138);
    this.texture.needsUpdate = true;
  }
}

export interface Cockpit {
  choose(id: BuiltModel, seat: Triple): void;
  /** `seconds` is the time of the simulation. Call after the car has been placed. */
  update(player: PlayerState, carInverse: Matrix4, s: number, seconds: number): void;
}

/** Live instruments, screen and mirrors for whoever looks out of the player's car. */
export function createCockpit(ctx: GameContext, uniforms: CockpitUniforms): Cockpit {
  // Made at load, so that the first look inside does not stall.
  const screen = new CentreScreen(ctx);
  uniforms.uScreen.value = screen.texture;
  const eye = new Vector3();
  let lap = NaN;
  let since = 0;
  let drawn = false;
  ctx.bus.on('game:reset', () => (lap = NaN));
  return {
    choose(id, seat) {
      const { dash, inside, outside, glass } = CABINS[id];
      uniforms.uSeat.value.fromArray(seat);
      uniforms.uDash.value.fromArray(dash);
      uniforms.uMirrorIn.value.fromArray(inside);
      uniforms.uMirrorOut.value.fromArray(outside);
      uniforms.uGlassEdges.value.fromArray(glass);
    },
    update(player, carInverse, s, seconds) {
      const now = ctx.track.lap(s);
      // The first lap counts from the start, like the race does.
      if (Number.isNaN(lap) || seconds < since) since = 0;
      else if (now !== lap) since = seconds;
      lap = now;
      const revs = player.redline > 0 ? player.rpm / (player.redline * 1.08) : 0;
      uniforms.uGauges.value.set(revs, (Math.abs(player.speed) * 3.6) / TOP_SPEED, Math.max(player.boostCharge, 0));
      uniforms.uWarnings.value.set(player.handbrake ? 1 : 0, player.damage > 0.35 ? 1 : 0, revs > 0.88 ? 1 : 0);
      // The camera moves after the cars, so this is one frame old. Good enough to save the drawing when nobody looks.
      eye.copy(ctx.camera.position).applyMatrix4(carInverse);
      if (drawn && ctx.preferences.cameraView !== 'cockpit' && eye.distanceTo(uniforms.uSeat.value) > 0.6) return;
      drawn = true;
      screen.draw(player, s, seconds - since);
    },
  };
}
