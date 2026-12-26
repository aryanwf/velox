import {
  BufferAttribute,
  Color,
  CustomBlending,
  InstancedBufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MaxEquation,
  Mesh,
  OneFactor,
  OrthographicCamera,
  RepeatWrapping,
  ReverseSubtractEquation,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type InstancedBufferGeometry,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { FrameInfo, GameContext } from '../core/types';
import type { Ground, GroundSampler } from './ground';
import { quadGeometry } from './particles';
import { FULLSCREEN_VERTEX } from './postShaders';
import { MAX_VEHICLES, type VehicleBoxes } from './vehicleBoxes';

/** Metres of road in the texture, across and along. The length divides ORIGIN_STEP, so tracks survive an origin shift. */
export const TRACKS_WIDTH = 16;
export const TRACKS_LENGTH = 128;
/** The texture shows this many metres ahead of the player; the rest lies behind. */
const AHEAD = 88;
const WHEELS = 4;
/** Longer jumps in one frame are not driving: a restart, or a car that was moved. */
const JUMP = 6;
/** After a jump, tracks are laid this far back, so that a single frozen frame shows them too. */
const LAID = 36;
const DRY_SECONDS = 0.25;

/**
 * One texture that scrolls with the road and remembers where tyres went, for every car.
 * Red is snow pressed down, green rubber on asphalt, blue water pushed aside, alpha snow piled up at the edges.
 */
export class TyreTracks {
  private readonly target: WebGLRenderTarget;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly geometry: InstancedBufferGeometry;
  private readonly ends: Float32Array;
  private readonly marks: Float32Array;
  /** x and z of every wheel in the last frame. */
  private readonly last = new Float32Array(MAX_VEHICLES * WHEELS * 2).fill(Number.NaN);
  private readonly ground: Ground = { snow: 0, water: 0, rubber: 0 };
  private readonly quad = new FullScreenQuad();
  private readonly dry = new ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.0, 0.0, 6.0 / 255.0, 0.0); }',
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: CustomBlending,
    blendEquation: ReverseSubtractEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });
  private readonly clearColor = new Color();
  private count = 0;
  private front = Number.NaN;
  private dried = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    private readonly boxes: VehicleBoxes,
    private readonly sample: GroundSampler,
  ) {
    const scale = ctx.quality.name === 'low' ? 1 : 2;
    this.target = new WebGLRenderTarget(256 * scale, 1024 * scale, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      wrapT: RepeatWrapping,
      anisotropy: 8,
    });
    ctx.uniforms.uTyreTracks.value = this.target.texture;
    // A segment that crosses the end of the texture is drawn on both sides of it.
    const max = MAX_VEHICLES * WHEELS * 2;
    this.ends = new Float32Array(max * 4);
    this.marks = new Float32Array(max * 4);
    this.geometry = quadGeometry();
    this.geometry.setAttribute('ends', new InstancedBufferAttribute(this.ends, 4));
    this.geometry.setAttribute('mark', new InstancedBufferAttribute(this.marks, 4));
    const mesh = new Mesh(
      this.geometry,
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        transparent: true,
        side: 2,
        blending: CustomBlending,
        blendEquation: MaxEquation,
        blendSrc: OneFactor,
        blendDst: OneFactor,
        vertexShader: /* glsl */ `
          /** x and z in metres, from and to, with z within the texture. */
          attribute vec4 ends;
          /** Snow, rubber, water, width of the tyre. */
          attribute vec4 mark;
          varying float vAcross;
          varying vec4 vMark;
          void main() {
            vec2 along = ends.zw - ends.xy;
            vec2 dir = along / max(length(along), 0.001);
            // Wider than the tyre, for the snow piled up beside it. A little longer, so that segments join.
            vec2 at = mix(ends.xy - dir * 0.04, ends.zw + dir * 0.04, position.y) + vec2(-dir.y, dir.x) * position.x * mark.w;
            vAcross = position.x * 2.0;
            vMark = mark;
            gl_Position = vec4(at.x / ${(TRACKS_WIDTH / 2).toFixed(1)}, at.y / ${(TRACKS_LENGTH / 2).toFixed(1)} - 1.0, 0.0, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying float vAcross;
          varying vec4 vMark;
          void main() {
            float d = abs(vAcross);
            float tyre = smoothstep(1.15, 0.85, d);
            float edge = smoothstep(0.9, 1.25, d) * smoothstep(2.0, 1.35, d);
            gl_FragColor = vec4(vMark.x * tyre, vMark.y * tyre, vMark.z * tyre, vMark.x * edge);
          }
        `,
      }),
    );
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    ctx.bus.on('origin:shift', ({ dz }) => {
      for (let i = 1; i < this.last.length; i += 2) this.last[i]! += dz;
      this.front += dz;
    });
  }

  update(frame: FrameInfo): void {
    const { renderer, target, boxes } = this;
    const { autoClear } = renderer;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    renderer.setClearColor(0x000000, 0);
    this.scroll();
    this.count = 0;
    for (let i = 0; i < boxes.count; i++) this.follow(frame, i);
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    this.dried += Math.min(frame.dt, DRY_SECONDS);
    if (this.dried >= DRY_SECONDS) {
      this.dried -= DRY_SECONDS;
      this.quad.material = this.dry;
      this.quad.render(renderer);
    }
    this.geometry.instanceCount = this.count;
    (this.geometry.getAttribute('ends') as BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('mark') as BufferAttribute).needsUpdate = true;
    renderer.render(this.scene, this.camera);
    renderer.setClearColor(this.clearColor, alpha);
    renderer.autoClear = autoClear;
  }

  /** Wipes the stretch of road that has just come into the texture. */
  private scroll(): void {
    const front = this.boxes.place[0]!.y - AHEAD;
    const { renderer, target } = this;
    const fresh = this.front - front;
    this.front = front;
    if (fresh === 0) return;
    target.scissorTest = true;
    const rows = target.height;
    const clear = (from: number, count: number) => {
      target.scissor.set(0, from, target.width, count);
      renderer.setRenderTarget(target);
      renderer.clear(true, false, false);
    };
    if (!(fresh > 0 && fresh < TRACKS_LENGTH / 2)) {
      this.last.fill(Number.NaN);
      clear(0, rows);
    } else {
      const from = Math.floor(this.within(front) * (rows / TRACKS_LENGTH));
      const count = Math.ceil(fresh * (rows / TRACKS_LENGTH)) + 1;
      clear(from, Math.min(count, rows - from));
      if (from + count > rows) clear(0, from + count - rows);
    }
    target.scissorTest = false;
    target.scissor.set(0, 0, target.width, target.height);
  }

  private follow(frame: FrameInfo, vehicle: number): void {
    const { boxes, last, ground } = this;
    const { player, traffic } = frame.sim;
    const place = boxes.place[vehicle]!;
    const axles = boxes.wheels[vehicle]!;
    const centre = boxes.straightX[vehicle]!;
    // Only what lies within the texture; traffic further ahead would write into the road behind.
    const inside = place.y > this.front + 8 && place.y < this.front + TRACKS_LENGTH - 8;
    for (let w = 0; w < WHEELS; w++) {
      const lx = w % 2 === 0 ? -axles.x : axles.x;
      const lz = w < 2 ? axles.y : axles.z;
      const x = centre + lx * place.w + lz * place.z;
      const z = place.y - lx * place.z + lz * place.w;
      const at = (vehicle * WHEELS + w) * 2;
      let fromX = last[at]!;
      let fromZ = last[at + 1]!;
      last[at] = x;
      last[at + 1] = z;
      if (!inside) {
        last[at] = Number.NaN;
        continue;
      }
      if (!(Math.hypot(x - fromX, z - fromZ) < JUMP)) {
        fromX = x;
        fromZ = Math.min(z + LAID, this.front + TRACKS_LENGTH - 2);
      } else if (Math.hypot(x - fromX, z - fromZ) < 0.01) {
        // Standing: wait until there is a segment worth drawing.
        last[at] = fromX;
        last[at + 1] = fromZ;
        continue;
      }
      const wheel = vehicle === 0 ? player.wheels?.[w] : undefined;
      const slip = wheel?.slip ?? (vehicle === 0 ? 0 : Math.max(0, (traffic[vehicle - 1]?.brake ?? 0) - 0.85) * 4);
      const load = wheel && 'load' in wheel ? Math.min(1, Number(wheel.load)) : 1;
      if (load <= 0.02) continue;
      this.sample(this.ctx.space.toS(z), x, ground);
      // Rolling tyres leave nothing on asphalt.
      const skid = Math.min(1, Math.max(0, slip - 0.25) * 1.4) * ground.rubber;
      if (ground.snow + ground.water + skid < 0.02) continue;
      this.segment(fromX, fromZ, x, z, ground.snow * (0.65 + 0.35 * slip) * load, skid * load, ground.water * load, w < 2 ? 0.25 : 0.3);
    }
  }

  private segment(ax: number, az: number, bx: number, bz: number, snow: number, rubber: number, water: number, width: number): void {
    const base = Math.floor(az / TRACKS_LENGTH) * TRACKS_LENGTH;
    const push = (shift: number) => {
      const at = this.count * 4;
      if (at >= this.ends.length) return;
      this.ends.set([ax, az - base + shift, bx, bz - base + shift], at);
      // The quad is twice as wide as the tyre: see vAcross.
      this.marks.set([snow, rubber, water, width], at);
      this.count++;
    };
    push(0);
    if (bz - base < 0.1) push(TRACKS_LENGTH);
    else if (bz - base > TRACKS_LENGTH - 0.1) push(-TRACKS_LENGTH);
  }

  private within(z: number): number {
    return ((z % TRACKS_LENGTH) + TRACKS_LENGTH) % TRACKS_LENGTH;
  }
}
