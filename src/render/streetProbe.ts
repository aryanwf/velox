import { CubeCamera, HalfFloatType, LinearMipmapLinearFilter, Vector3, WebGLCubeRenderTarget, type PerspectiveCamera, type WebGLRenderer } from 'three';
import { LAYER } from '../core/stages';
import type { Trials } from '../core/trials';
import { lerpState, type FrameInfo, type GameContext } from '../core/types';
import { PROBE_EVERY } from './quality';
import type { StandIns } from './standIns';
import type { StreetUniforms } from './surfaces';

const SIZES = { low: 64, medium: 128, high: 256, ultra: 512 } as const;
/** Height at which the street is captured: that of a car's shoulder line. */
const EYE = 1.1;

/**
 * The street around the player as a cube map, for paint and glass. One face is drawn per frame; a finished cube fades in
 * over the previous one. nsrStreet() in surfaces.ts projects it onto the walls, so it stays in place between updates.
 */
export class StreetProbe {
  private readonly cubes: WebGLCubeRenderTarget[];
  private readonly rig: CubeCamera;
  private readonly at = new Vector3();
  private face = 0;
  private shown = 0;
  private drawing = 1;
  private started = false;
  private wait = 0;
  /** Frames per face. */
  private every: number;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    private readonly street: StreetUniforms,
    private readonly standIns: StandIns,
  ) {
    const size = SIZES[ctx.quality.name];
    this.every = PROBE_EVERY[ctx.quality.name];
    this.cubes = [0, 1, 2].map(
      () => new WebGLCubeRenderTarget(size, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter }),
    );
    this.rig = new CubeCamera(0.4, 160, this.cubes[0]!);
    this.rig.coordinateSystem = renderer.coordinateSystem;
    this.rig.updateCoordinateSystem();
    ctx.bus.on('origin:shift', ({ dz }) => {
      this.at.z += dz;
      street.uStreetPosA.value.z += dz;
      street.uStreetPosB.value.z += dz;
    });
  }

  setTrials(trials: Trials): void {
    const preset = PROBE_EVERY[this.ctx.quality.name];
    this.every = trials.has('probe2') && preset === 1 ? 2 : preset;
    this.wait = 0;
  }

  /** The second and third cube are otherwise made while driving, when their turn comes. */
  warm(): void {
    for (const cube of this.cubes) this.renderer.initRenderTarget(cube);
  }

  update(frame: FrameInfo): void {
    const { street } = this;
    if (!this.started || frame.dt === 0 || frame.dt > 0.25) {
      // A frozen frame or a jump: everything at once, so the picture depends on this moment alone.
      this.started = true;
      this.aim(frame, 0);
      for (this.face = 0; this.face < 6; this.face++) this.capture(this.cubes[this.shown]!);
      this.face = 0;
      this.drawing = (this.shown + 1) % 3;
      street.uStreetPosA.value.copy(this.at);
      street.uStreetPosB.value.copy(this.at);
      this.bind(this.shown, this.shown, 1);
      return;
    }
    this.wait = (this.wait + 1) % this.every;
    if (this.wait !== 0) return;
    if (this.face === 0) this.aim(frame, 0.12 * this.every);
    this.capture(this.cubes[this.drawing]!);
    this.face++;
    if (this.face < 6) {
      street.uStreetMix.value = Math.min(1, street.uStreetMix.value + 1 / 5);
      return;
    }
    this.face = 0;
    const before = this.shown;
    this.shown = this.drawing;
    this.drawing = 3 - before - this.shown;
    street.uStreetPosA.value.copy(street.uStreetPosB.value);
    street.uStreetPosB.value.copy(this.at);
    this.bind(before, this.shown, 0);
  }

  private aim(frame: FrameInfo, lead: number): void {
    const { player } = frame.sim;
    const { s, x } = lerpState(player, frame.alpha);
    const z = this.ctx.space.toZ(s + player.speed * lead);
    this.at.set(x * 0.6, EYE, z);
    this.ctx.space.place(this.at);
  }

  private bind(a: number, b: number, mix: number): void {
    this.street.uStreetA.value = this.cubes[a]!.texture;
    this.street.uStreetB.value = this.cubes[b]!.texture;
    this.street.uStreetMix.value = mix;
  }

  private capture(target: WebGLCubeRenderTarget): void {
    const { renderer, rig } = this;
    const { scene, uniforms } = this.ctx;
    rig.position.copy(this.at);
    rig.updateMatrixWorld(true);
    const camera = rig.children[this.face] as PerspectiveCamera;
    // Everything but the player's own car, which would block the view.
    camera.layers.mask = (1 << LAYER.SHARED) | (1 << LAYER.DETAIL) | (1 << LAYER.GROUND);
    const hero = scene.getObjectByName('hero');
    const heroShown = hero?.visible ?? false;
    if (hero) hero.visible = false;
    const { uStreetA, uStreetB, uStreetOn } = this.street;
    const kept = [uStreetA.value, uStreetB.value, uniforms.uReflectionMap.value, uniforms.uReflectionStrength.value] as const;
    uStreetA.value = uStreetB.value = uniforms.uReflectionMap.value = null;
    uStreetOn.value = uniforms.uReflectionStrength.value = 0;
    target.texture.generateMipmaps = this.face === 5;
    renderer.setRenderTarget(target, this.face);
    this.standIns.apply();
    renderer.render(scene, camera);
    this.standIns.restore();
    [uStreetA.value, uStreetB.value, uniforms.uReflectionMap.value, uniforms.uReflectionStrength.value] = kept;
    uStreetOn.value = 1;
    if (hero) hero.visible = heroShown;
  }
}
