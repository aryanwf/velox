import { PCFShadowMap, type Material, type Mesh, type WebGLRenderer } from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import type { MapEnvironment } from '../core/environment';
import { LAYER } from '../core/stages';
import type { GameContext, Placement } from '../core/types';

/** The sun of a map that asks for shadows: two cascades, fitted to what the camera sees. */
export class MapShadows {
  private readonly sun: SunLight;
  private casters = -1;

  constructor(
    renderer: WebGLRenderer,
    private readonly ctx: GameContext,
    private readonly map: MapEnvironment,
  ) {
    const { reach, mapSize, softness } = map.shadows!;
    const far = reach.at(-1)!;
    this.sun = new SunLight(map.sun.color, map.sun.intensity);
    this.sun.castShadow = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    const { shadow } = this.sun;
    shadow.camera.far = far;
    shadow.mapSize.setScalar(mapSize);
    // Metres to pixels of the near cascade, which is about as wide as half the reach.
    shadow.radius = Math.max(1, (softness * mapSize) / (far * 0.5));
    shadow.bias = -0.0004;
    shadow.normalBias = 0.06;
    for (const layer of [LAYER.SHARED, LAYER.DETAIL, LAYER.DETAIL_NO_REFLECT, LAYER.FULL, LAYER.GROUND, LAYER.SHADOW_ONLY]) {
      shadow.camera.layers.enable(layer);
    }
    ctx.scene.add(this.sun);
  }

  update(): void {
    this.sun.position.copy(this.map.sun.direction);
    this.sun.color.copy(this.map.sun.color);
    this.sun.intensity = this.map.sun.intensity;
    const { scene } = this.ctx;
    if (this.casters === scene.children.length) return;
    this.casters = scene.children.length;
    scene.traverse((object) => this.prepare(object as Mesh));
  }

  /** Vehicles cast and receive. What the map made has chosen for itself. */
  private prepare(mesh: Mesh): void {
    if (!mesh.isMesh || mesh.castShadow || mesh.receiveShadow || mesh.customDepthMaterial) return;
    const material = mesh.material as Material;
    const placement = material.userData?.['placement'] as Placement | undefined;
    if (!placement || material.transparent) return;
    mesh.castShadow = mesh.receiveShadow = true;
    if (placement !== 'fixed') mesh.customDepthMaterial = this.ctx.surfaces.depth(undefined, placement);
  }
}
