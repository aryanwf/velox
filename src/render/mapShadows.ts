import { Matrix4, PCFShadowMap, WebGLRenderTarget, type IUniform, type Light, type Material, type Mesh, type Object3D, type Texture, type WebGLRenderer } from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import type { MapEnvironment } from '../core/environment';
import { LAYER } from '../core/stages';
import type { GameContext, Placement } from '../core/types';

/**
 * A layer with nothing to draw on it, for a pass that draws shadow maps and no picture. All lights are on it: three.js
 * counts the lights a camera sees, and a pass that sees fewer makes it work out every material's shader again afterwards,
 * twice a frame and with plenty of garbage.
 */
const SUN_ONLY = 30;

export interface ShadowUniforms {
  readonly uSunMap: IUniform<Texture | null>;
  readonly uSunMatrix: IUniform<Matrix4[]>;
}

/** Whether the sun reaches a point in the air, 0..1. The two cascades lie side by side in one map. */
export const SUNLIT_GLSL = /* glsl */ `
uniform highp sampler2DShadow uSunMap;
uniform mat4 uSunMatrix[2];
float nsrSunlit(vec3 at) {
  for (int i = 0; i < 2; i++) {
    vec3 p = (uSunMatrix[i] * vec4(at, 1.0)).xyz;
    vec2 tile = vec2(p.x * 2.0 - float(i), p.y);
    if (min(tile.x, tile.y) > 0.01 && max(tile.x, tile.y) < 0.99 && p.z < 1.0) return textureLod(uSunMap, p, 0.0);
  }
  return 1.0;
}
`;

/** The sun of a map that asks for shadows: two cascades, fitted to what the camera sees. */
export class MapShadows {
  private readonly sun: SunLight;
  private casters = -1;
  private readonly nothing = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  readonly uniforms: ShadowUniforms = { uSunMap: { value: null }, uSunMatrix: { value: [new Matrix4(), new Matrix4()] } };

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    /** Null while there is no sun, as in the city at night. */
    public map: MapEnvironment | null,
  ) {
    if (!map?.shadows) throw new Error('MapShadows needs a map with shadows');
    const { reach, softness } = map.shadows;
    const mapSize = map.shadows.mapSize * { low: 0.5, medium: 0.5, high: 1, ultra: 1.5 }[ctx.quality.name];
    const far = reach.at(-1)! * (ctx.quality.name === 'ultra' ? 1.35 : 1);
    this.sun = new SunLight(map.sun.color, map.sun.intensity);
    this.sun.castShadow = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    // Here as well as in update(): warming up draws the shadows before that has run.
    this.sun.layers.enable(SUN_ONLY);
    const { shadow } = this.sun;
    shadow.camera.far = far;
    shadow.mapSize.setScalar(mapSize);
    // Metres to pixels of the near cascade, which is about as wide as half the reach.
    shadow.radius = Math.max(1, (softness * mapSize) / (far * 0.5));
    shadow.bias = -0.0004;
    shadow.normalBias = 0.06;
    for (const layer of [LAYER.SHARED, LAYER.DETAIL, LAYER.DETAIL_NO_REFLECT, LAYER.FULL, LAYER.GROUND, LAYER.SHADOW_ONLY, LAYER.REFLECTION_ONLY]) {
      shadow.camera.layers.enable(layer);
    }
    ctx.scene.add(this.sun);
  }

  /** As many new meshes as old ones may have changed places, which the count in update() would not show. */
  sceneChanged(): void {
    this.casters = -1;
  }

  update(): void {
    if (!this.map) {
      this.sun.intensity = 0;
      return;
    }
    this.sun.position.copy(this.map.sun.direction);
    this.sun.color.copy(this.map.sun.color);
    this.sun.intensity = this.map.sun.intensity;
    const { scene } = this.ctx;
    if (this.casters === scene.children.length) return;
    this.casters = scene.children.length;
    scene.traverse((object) => {
      if ((object as Light).isLight) object.layers.enable(SUN_ONLY);
      else this.prepare(object as Mesh);
    });
  }

  /**
   * Draws the shadow maps, once per frame and fitted to the player's view. Left to itself, three.js would draw them again
   * for the mirror and for every face of the street cube. Call before any other pass.
   */
  render(): void {
    if (!this.map || this.map.sun.intensity <= 0) return;
    const { renderer, uniforms } = this;
    const { scene, camera } = this.ctx;
    const { shadow } = this.sun;
    const { mask } = camera.layers;
    camera.layers.set(SUN_ONLY);
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(this.nothing);
    renderer.render(scene, camera);
    camera.layers.mask = mask;
    uniforms.uSunMap.value = shadow.map?.depthTexture ?? null;
    uniforms.uSunMatrix.value.forEach((matrix, i) => matrix.copy(shadow.getMatrix(i)));
  }

  /** Vehicles cast and receive. What the map made has chosen for itself. */
  private prepare(mesh: Mesh): void {
    if (!mesh.isMesh || mesh.castShadow || mesh.receiveShadow || mesh.customDepthMaterial) return;
    const material = mesh.material as Material;
    const placement = material.userData?.['placement'] as Placement | undefined;
    if (!placement || material.transparent) return;
    mesh.receiveShadow = true;
    if (!this.casts(mesh)) return;
    mesh.castShadow = true;
    if (placement !== 'fixed') mesh.customDepthMaterial = this.ctx.surfaces.depth(undefined, placement);
  }

  private casts(mesh: Mesh): boolean {
    const { mask } = mesh.layers;
    // Flat ground shades nothing.
    if (mask === 1 << LAYER.GROUND) return false;
    // The player's car and opponents have a light copy for the mirror, a tenth of the triangles. In a shadow nobody can tell.
    const copy = mask === 1 << LAYER.REFLECTION_ONLY;
    let top: Object3D = mesh;
    while (top.parent && top.parent !== this.ctx.scene) top = top.parent;
    return top.name === 'hero' || mesh.name.startsWith('rivals-') ? copy : !copy;
  }
}
